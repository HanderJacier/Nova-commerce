<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        DB::table('users')
            ->where('email', 'admin@nova-commerce.local')
            ->update(['is_admin' => false]);
    }

    public function down(): void
    {
        // Do not restore the known default administrator privilege.
    }
};
