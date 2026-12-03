<?php

namespace App\Http\Controllers\Auth;

use App\Accounts\AuditLogger;
use App\Accounts\Totp;
use App\Http\Controllers\Controller;
use BaconQrCode\Renderer\Image\SvgImageBackEnd;
use BaconQrCode\Renderer\ImageRenderer;
use BaconQrCode\Renderer\RendererStyle\RendererStyle;
use BaconQrCode\Writer;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/** TOTP MFA for Admin/Owner. Not a second login: it is a step of the same email+password login. */
class MfaController extends Controller
{
    public function __construct(private Totp $totp) {}

    public function showSetup(Request $request)
    {
        $user = $request->user();
        abort_unless($user->isStaff(), 403);
        if ($user->hasMfa()) {
            return redirect()->route('mfa.challenge');
        }
        $secret = $request->session()->get('mfa_pending_secret') ?? $this->totp->generateSecret();
        $request->session()->put('mfa_pending_secret', $secret);
        $uri = $this->totp->uri($user, $secret);
        $svg = (new Writer(new ImageRenderer(new RendererStyle(200), new SvgImageBackEnd)))->writeString($uri);

        return view('auth.mfa-setup', ['secret' => $secret, 'qr' => 'data:image/svg+xml;base64,'.base64_encode($svg)]);
    }

    public function confirmSetup(Request $request, AuditLogger $audit)
    {
        $user = $request->user();
        abort_unless($user->isStaff(), 403);
        $request->validate(['code' => ['required', 'string']]);
        $secret = (string) $request->session()->get('mfa_pending_secret');
        if ($secret === '' || ! $this->totp->verifySecret($secret, $request->input('code'))) {
            throw ValidationException::withMessages(['code' => __('Kode tidak cocok. Periksa jam perangkat dan coba lagi.')]);
        }
        $user->forceFill(['mfa_secret' => $secret, 'mfa_confirmed_at' => now(), 'mfa_last_timestep' => null])->save();
        $request->session()->forget('mfa_pending_secret');
        $request->session()->put('mfa_passed_at', time());
        $audit->record($user, 'mfa.enrol', $user);

        return redirect()->intended(route('admin.dashboard'))->with('status', __('MFA aktif.'));
    }

    public function showChallenge(Request $request)
    {
        $user = $request->user();
        abort_unless($user->isStaff(), 403);
        if (! $user->hasMfa()) {
            return redirect()->route('mfa.setup');
        }

        return view('auth.mfa-challenge');
    }

    public function challenge(Request $request, AuditLogger $audit)
    {
        $user = $request->user();
        abort_unless($user->isStaff(), 403);
        $request->validate(['code' => ['required', 'string']]);
        if (! $this->totp->verifyUser($user, $request->input('code'))) {
            $audit->record($user, 'mfa.failed', $user);
            throw ValidationException::withMessages(['code' => __('Kode MFA salah atau sudah dipakai.')]);
        }
        $request->session()->put('mfa_passed_at', time());

        return redirect()->intended(route('admin.dashboard'));
    }
}
