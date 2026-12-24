<?php

namespace App\Models;

use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\HasApiTokens;

/**
 * @property int $id
 * @property string $name
 * @property ?string $email set by the provider; works in place of the name when logging in
 * @property string $role owner | cashier
 * @property string $pin_hash
 * @property bool $active
 */
class User extends Authenticatable
{
    use HasApiTokens;

    protected $fillable = ['name', 'email', 'role', 'pin_hash', 'active'];

    protected $hidden = ['pin_hash'];

    protected function casts(): array
    {
        return ['active' => 'boolean'];
    }

    public function isOwner(): bool
    {
        return $this->role === 'owner';
    }

    public function toPublic(): array
    {
        return ['id' => $this->id, 'name' => $this->name, 'role' => $this->role];
    }

    /** Check a PIN. Hashes imported from version 1 (PBKDF2) are upgraded to bcrypt on first success. */
    public function checkPin(string $pin): bool
    {
        if (str_starts_with($this->pin_hash, 'pbkdf2_sha256$')) {
            [, $rounds, $salt, $hash] = explode('$', $this->pin_hash) + [null, null, null, null];
            $ok = $salt && $hash && hash_equals($hash, hash_pbkdf2('sha256', $pin, (string) hex2bin($salt), (int) $rounds, 64));
            if ($ok) {
                $this->forceFill(['pin_hash' => Hash::make($pin)])->save();
            }

            return $ok;
        }

        return Hash::check($pin, $this->pin_hash);
    }
}
