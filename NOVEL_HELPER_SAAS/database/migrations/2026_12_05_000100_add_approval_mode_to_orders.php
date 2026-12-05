<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->string('approval_mode', 32)->nullable();
        });
    }

    public function down(): void
    {
        if (DB::table('orders')->whereNotNull('approval_mode')->exists()) {
            throw new RuntimeException('Retain recorded payment decisions. Roll back application code only.');
        }
        Schema::table('orders', function (Blueprint $table) {
            $table->dropColumn('approval_mode');
        });
    }
};
