@extends('layouts.app')
@section('title', __('edition.studio'))
@section('content')
<section class="opening">
  <div class="opening-copy"><p class="eyebrow"><span class="inkline"></span>{{ __('edition.studio') }}</p>
    <h1>{{ __('edition.hero') }} <em>{{ __('edition.hero2') }}</em></h1>
    <p class="intro">{{ __('edition.intro') }}</p>
    <div class="button-row"><a class="btn" href="{{ $writingUrl }}">{{ __('edition.start') }} <span aria-hidden="true">↗</span></a><a class="quiet" href="#workflow">{{ __('edition.watch') }} <span aria-hidden="true">↓</span></a></div>
  </div>
  <figure class="hero-art"><div><button type="button" class="zoom" aria-label="{{ __('edition.enlarge').' · '.__('edition.caption') }}"><img src="{{ asset('media/novel/edit.webp') }}" width="1363" height="936" fetchpriority="high" alt="{{ __('edition.caption') }}"></button></div><figcaption><span>{{ __('Novel Helper') }} / {{ __('edition.studio') }}</span><span>{{ __('edition.caption') }}</span></figcaption></figure>
</section>
<section class="chapter" id="produk"><p class="eyebrow">{{ __('edition.gallery') }}</p><h2>{{ __('edition.proof') }}</h2>
<div class="gallery">@foreach(['read','notes'] as $mode)
  <figure><button class="zoom" type="button" aria-label="{{ __('edition.enlarge').' · '.__('edition.'.$mode) }}"><img loading="lazy" decoding="async" width="1363" height="936" src="{{ asset('media/novel/'.$mode.'.webp') }}" alt="{{ __('edition.'.$mode) }} — Atlas Pasang"><span class="expand" aria-hidden="true">⤢</span></button>
  <figcaption><h3>{{ __('edition.'.$mode) }}</h3><p>{{ __('edition.'.$mode.'Body') }}</p></figcaption></figure>
@endforeach</div></section>
<section id="workflow" class="chapter movie"><div><p class="eyebrow">{{ __('edition.how') }}</p><h2>{{ __('edition.movie') }}</h2><p>{{ __('edition.movieBody') }}</p>
<ol class="steps">@foreach(['edit','notes','backup'] as $step)<li><strong>{{ __('edition.'.$step) }}</strong><p>{{ __('edition.'.$step.'Body') }}</p></li>@endforeach</ol></div>
<video controls playsinline preload="none" width="1152" height="792" poster="{{ asset('media/novel/split.webp') }}" aria-label="{{ __('edition.movie') }}"><source src="{{ asset('media/novel/workflow.mp4') }}" type="video/mp4"></video></section>
@if($stagingPreview)
<section class="chapter">@include('partials.staging-prices')<a class="quiet" href="{{ route('pricing') }}">{{ __('edition.viewPlan') }} ↗</a></section>
@endif
<section class="chapter faq"><div><p class="eyebrow">{{ __('Bantuan') }}</p><h2>{{ __('edition.faq') }}</h2></div>
<div>@foreach([['faq1','faq1a'],['faq2','backupBody'],['privacy','privacyBody'],['faq3','faq3a']] as [$q,$answer])<details><summary>{{ __('edition.'.$q) }}</summary><p>{{ __('edition.'.$answer) }}</p></details>@endforeach
@if($stagingPreview)<details><summary>{{ __('business.faq') }}</summary><p>{{ __($checkoutOpen ? 'business.offer' : 'business.closed') }}</p></details>@endif</div></section>
@include('partials.support')
<dialog id="media-dialog" aria-label="{{ __('edition.enlarge') }}"><form method="dialog"><button class="btn small">{{ __('edition.close') }} ×</button></form><img alt=""></dialog>
@endsection
