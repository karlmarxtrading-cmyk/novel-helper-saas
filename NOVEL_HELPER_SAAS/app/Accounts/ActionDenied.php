<?php

namespace App\Accounts;

use RuntimeException;

/** A staff/customer action refused by a server-side rule. $reason is a stable machine key. */
class ActionDenied extends RuntimeException
{
    public function __construct(public readonly string $reason, string $message = '')
    {
        parent::__construct($message !== '' ? $message : $reason);
    }

    public function userMessage(): string
    {
        return __('errors.'.$this->reason) !== 'errors.'.$this->reason ? __('errors.'.$this->reason) : $this->getMessage();
    }
}
