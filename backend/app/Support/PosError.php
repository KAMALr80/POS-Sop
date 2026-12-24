<?php

namespace App\Support;

use RuntimeException;

/** A message for the person at the counter. Rendered as {"error": "..."} with the given HTTP status. */
class PosError extends RuntimeException
{
    public function __construct(string $message, public readonly int $status = 400)
    {
        parent::__construct($message);
    }

    public static function notFound(string $message = 'Record not found'): self
    {
        return new self($message, 404);
    }

    public static function forbidden(string $message = 'Only the owner can do this'): self
    {
        return new self($message, 403);
    }
}
