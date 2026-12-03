<?php

namespace App\Studio;

use RuntimeException;

/**
 * The private Novel Helper build (outside public/). Only files listed in the
 * manifest written by `php artisan studio:install` can ever be served; the
 * request path is used solely as a lookup key, never as a filesystem path.
 */
final class StudioDist
{
    public const MANIFEST = '.studio-manifest.json';

    /** Files of the static build that are host configuration, not app shell. */
    public const EXCLUDED = ['_headers', '404.html'];

    public const MIME = [
        'html' => 'text/html; charset=utf-8',
        'js' => 'text/javascript; charset=utf-8',
        'css' => 'text/css; charset=utf-8',
        'json' => 'application/json; charset=utf-8',
        'webmanifest' => 'application/manifest+json; charset=utf-8',
        'svg' => 'image/svg+xml',
        'png' => 'image/png',
        'ico' => 'image/x-icon',
        'woff2' => 'font/woff2',
        'wasm' => 'application/wasm',
    ];

    private ?array $manifest = null;

    public function __construct(private ?string $root = null)
    {
        $this->root ??= (string) config('novel_helper.studio.dist_path');
    }

    public function root(): string
    {
        return rtrim($this->root, '/\\');
    }

    public function installed(): bool
    {
        return is_file($this->root().DIRECTORY_SEPARATOR.self::MANIFEST);
    }

    public function manifest(): array
    {
        if ($this->manifest === null) {
            $file = $this->root().DIRECTORY_SEPARATOR.self::MANIFEST;
            if (! is_file($file)) {
                throw new RuntimeException('Studio build is not installed. Run: php artisan studio:install');
            }
            $this->manifest = json_decode((string) file_get_contents($file), true, 512, JSON_THROW_ON_ERROR);
        }

        return $this->manifest;
    }

    /** @return array{path:string, sha256:string, size:int, mime:string}|null */
    public function lookup(string $requestPath): ?array
    {
        $key = $requestPath === '' ? 'index.html' : $requestPath;
        $entry = $this->manifest()['files'][$key] ?? null;

        return $entry ? ['path' => $key] + $entry : null;
    }

    public function bytes(string $key): string
    {
        $entry = $this->manifest()['files'][$key] ?? throw new RuntimeException('Not in manifest');
        $bytes = (string) file_get_contents($this->root().DIRECTORY_SEPARATOR.str_replace('/', DIRECTORY_SEPARATOR, $key));
        if (hash('sha256', $bytes) !== $entry['sha256']) {
            throw new RuntimeException('Studio file changed on disk after install: '.$key);
        }

        return $bytes;
    }

    public function csp(): string
    {
        return (string) $this->manifest()['csp'];
    }

    public static function mimeFor(string $path): ?string
    {
        return self::MIME[strtolower(pathinfo($path, PATHINFO_EXTENSION))] ?? null;
    }
}
