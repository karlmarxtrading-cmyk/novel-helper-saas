<?php

namespace App\Support;

use App\Billing\StagingTrial;
use App\Models\User;
use Illuminate\Notifications\Messages\MailMessage;

final class AccountMail
{
    public static function message(User $user, string $url, bool $verification): MailMessage
    {
        $sandbox = StagingTrial::mailSandbox($user);
        if (! $sandbox && config('mail.default') === 'log') {
            throw new \RuntimeException('An outbound mail transport is required.');
        }
        $label = $verification ? __('Verifikasi alamat email') : __('Atur ulang kata sandi');
        $mail = (new MailMessage)->subject($label.' · Novel Helper')
            ->greeting(__('Halo, :name.', ['name' => $user->name]))
            ->line($verification ? __('Konfirmasikan alamat email untuk akun Novel Helper Anda.') : __('Kami menerima permintaan untuk mengatur ulang kata sandi akun Anda.'))
            ->action($label, $url)
            ->line(__('Jika Anda tidak meminta email ini, Anda dapat mengabaikannya.'))
            ->salutation('Novel Helper');
        if ($sandbox) {
            $mail->mailer('qa_loopback')->from('no-reply@novel.laravel.cloud', 'Novel Helper');
        }
        return $mail;
    }
}
