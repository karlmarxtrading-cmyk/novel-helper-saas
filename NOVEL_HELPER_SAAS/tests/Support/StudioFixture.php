<?php

namespace Tests\Support;

use Illuminate\Support\Facades\File;

/** A tiny fake studio build installed through the real studio:install command. */
trait StudioFixture
{
    protected string $studioDir;

    protected function installFakeStudio(): void
    {
        $src = storage_path('framework/testing/studio-src-'.getmypid());
        $this->studioDir = storage_path('framework/testing/studio-dist-'.getmypid());
        File::deleteDirectory($src);
        File::deleteDirectory($this->studioDir);
        File::ensureDirectoryExists($src.'/assets');
        File::ensureDirectoryExists($src.'/icons');
        $files = [
            'index.html' => '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'self\'"><script type="module" src="./assets/index-ABC123.js"></script></head><body><div id="root"></div></body></html>',
            'assets/index-ABC123.js' => 'console.log("PREMIUM_STUDIO_BYTES")',
            'assets/index-DEF456.css' => 'body{color:#000}',
            'assets/searchWorker-XYZ789.js' => 'self.onmessage=()=>{}',
            'theme-init.js' => 'document.documentElement.dataset.theme="light"',
            'manifest.webmanifest' => '{"name":"Novel Helper","start_url":"./","scope":"./"}',
            'icons/icon.svg' => '<svg xmlns="http://www.w3.org/2000/svg"/>',
            '404.html' => 'not found page',
            '_headers' => "/*\n  Content-Security-Policy: default-src 'self'; script-src 'self'; form-action 'none'; frame-ancestors 'none'\n",
        ];
        foreach ($files as $rel => $body) {
            File::put($src.'/'.$rel, $body);
        }
        $manifest = [];
        foreach ($files as $rel => $body) {
            if (in_array($rel, ['404.html', '_headers'], true)) {
                continue;
            }
            $manifest[$rel === 'index.html' ? './' : $rel] = hash('sha256', $body);
        }
        File::put($src.'/sw.js', "const CACHE_NAME = CACHE_PREFIX + '3.1.0-test'\nconst MANIFEST = ".json_encode($manifest, JSON_UNESCAPED_SLASHES)."\nself.addEventListener('fetch',()=>{})\n");
        $this->artisan('studio:install', ['source' => $src, '--target' => $this->studioDir])->assertSuccessful();
        config(['novel_helper.studio.dist_path' => $this->studioDir]);
        $this->app->forgetInstance(\App\Studio\StudioDist::class);
    }
}
