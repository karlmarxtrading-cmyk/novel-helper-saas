@if(session('status'))
    <div class="notice ok" role="status">{{ session('status') }}</div>
@endif
@if($errors->any())
    <div class="notice err" role="alert">
        <strong>{{ __('Tidak dapat diproses:') }}</strong>
        <ul>@foreach($errors->all() as $e)<li>{{ $e }}</li>@endforeach</ul>
    </div>
@endif
