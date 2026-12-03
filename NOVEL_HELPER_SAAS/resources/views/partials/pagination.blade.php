@if ($paginator->hasPages())
<nav class="pagination" role="navigation" aria-label="Pagination">
    @if ($paginator->onFirstPage())<span class="muted">&laquo;</span>@else<a href="{{ $paginator->previousPageUrl() }}" rel="prev">&laquo; {{ __('Sebelumnya') }}</a>@endif
    <span class="muted">{{ $paginator->currentPage() }}</span>
    @if ($paginator->hasMorePages())<a href="{{ $paginator->nextPageUrl() }}" rel="next">{{ __('Berikutnya') }} &raquo;</a>@else<span class="muted">&raquo;</span>@endif
</nav>
@endif
