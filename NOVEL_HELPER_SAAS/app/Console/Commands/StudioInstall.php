<?php

namespace App\Console\Commands;

use App\Studio\StudioDist;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\File;

/**
 * Copies a verified Novel Helper build into the PRIVATE runtime directory
 * (default: base_path('studio-dist'), never public/) and writes the allowlist
 * manifest the StudioController serves from.
 *
 * Hardening checks: refuses source maps, dotfiles, env files and anything whose
 * SHA-256 does not match the service worker's own precache manifest.
 */
class StudioInstall extends Command
{
    protected $signature = 'studio:install {source=studio-source/dist : Built studio directory} {--target= : Override STUDIO_DIST_PATH}';

    protected $description = 'Verify the Novel Helper build and install it into the private studio directory';

    public function handle(): int
    {
        $source = realpath(base_path($this->argument('source'))) ?: realpath($this->argument('source'));
        $target = $this->option('target') ?: (string) config('novel_helper.studio.dist_path');
        if (trim($target) === '') {
            $this->error('No target directory: set STUDIO_DIST_PATH or pass --target.');

            return self::FAILURE;
        }
        if (! $source || ! is_file($source.'/index.html') || ! is_file($source.'/sw.js')) {
            $this->error('No studio build at '.$this->argument('source').' (expected index.html and sw.js). Build it with: cd studio-source && npm ci && npm run build');

            return self::FAILURE;
        }
        $norm = fn (string $p) => strtolower(rtrim(str_replace('\\', '/', $p), '/')).'/';
        if (str_starts_with($norm($target), $norm(public_path())) || str_starts_with($norm($target), $norm(storage_path('app/public')))) {
            $this->error('Refusing to install premium studio files inside public/.');

            return self::FAILURE;
        }

        $files = [];
        foreach (File::allFiles($source, true) as $file) {
            $rel = str_replace('\\', '/', $file->getRelativePathname());
            $base = basename($rel);
            if (in_array($rel, StudioDist::EXCLUDED, true)) {
                continue;
            }
            if (str_ends_with($rel, '.map') || str_starts_with($base, '.') || preg_match('/(^|\/)(\.env|.*\.log|test-results|playwright-report|node_modules)(\/|$)/', $rel)) {
                $this->error("Refusing to publish {$rel} (source map, dotfile, log or test artifact).");

                return self::FAILURE;
            }
            $mime = StudioDist::mimeFor($rel);
            if (! $mime) {
                $this->error("Unknown file type, not allowlisted: {$rel}");

                return self::FAILURE;
            }
            $files[$rel] = ['sha256' => hash_file('sha256', $file->getPathname()), 'size' => $file->getSize(), 'mime' => $mime];
        }
        ksort($files);

        // Cross-check with the service worker's precache manifest (the same hashes the SW verifies).
        $sw = (string) file_get_contents($source.'/sw.js');
        if (! preg_match('/const MANIFEST = (\{.*?\})\r?\n/s', $sw, $m) || ! preg_match("/const CACHE_NAME = CACHE_PREFIX \+ '([^']+)'/", $sw, $v)) {
            $this->error('sw.js does not contain a precache manifest.');

            return self::FAILURE;
        }
        $precache = json_decode($m[1], true, 512, JSON_THROW_ON_ERROR);
        foreach ($precache as $path => $hash) {
            $key = $path === './' ? 'index.html' : $path;
            if (($files[$key]['sha256'] ?? null) !== $hash) {
                $this->error("Build mismatch: {$key} does not match the service-worker manifest.");

                return self::FAILURE;
            }
        }
        $headers = is_file($source.'/_headers') ? (string) file_get_contents($source.'/_headers') : '';
        if (! preg_match('/Content-Security-Policy:\s*(.+)/', $headers, $csp)) {
            $this->error('No Content-Security-Policy found in the build _headers file.');

            return self::FAILURE;
        }

        $staging = rtrim($target, '/\\').'.installing';
        File::deleteDirectory($staging);
        File::ensureDirectoryExists($staging);
        foreach ($files as $rel => $meta) {
            File::ensureDirectoryExists(dirname($staging.'/'.$rel));
            File::copy($source.'/'.$rel, $staging.'/'.$rel);
        }
        $manifest = [
            'version' => $v[1],
            'installed_at' => now()->utc()->toIso8601String(),
            'csp' => trim($csp[1]),
            'precache_count' => count($precache),
            'files' => $files,
        ];
        File::put($staging.'/'.StudioDist::MANIFEST, json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)."\n");

        $old = rtrim($target, '/\\').'.previous';
        File::deleteDirectory($old);
        if (is_dir($target)) {
            rename($target, $old);
        }
        rename($staging, $target);

        $this->info(sprintf('Installed studio %s: %d files (%d precached) into %s', $v[1], count($files), count($precache), $target));

        return self::SUCCESS;
    }
}
