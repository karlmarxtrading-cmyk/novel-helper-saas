// Portal helper: "copy account number" buttons. No anti-inspect guard here on purpose:
// login, account, checkout and admin pages must keep password managers, clipboard,
// keyboard shortcuts and screen readers fully working (dynanca_saas §5).
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-copy]')
  if (!button) return
  const source = document.querySelector(button.getAttribute('data-copy'))
  if (!source || !navigator.clipboard) return
  navigator.clipboard.writeText(source.textContent.trim()).then(() => {
    const label = button.textContent
    button.textContent = document.documentElement.lang === 'en' ? 'Copied' : 'Tersalin'
    setTimeout(() => { button.textContent = label }, 1500)
  }).catch(() => {})
})
