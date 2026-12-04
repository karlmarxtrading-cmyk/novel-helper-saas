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

document.addEventListener('click', (event) => {
  const trigger = event.target.closest('[data-review]')
  if (trigger) {
    const dialog = document.getElementById('review-' + trigger.dataset.review)
    const row = trigger.closest('.row-actions')
    const form = dialog.querySelector('.decision-form')
    form.reset()
    form.action = trigger.dataset.action
    dialog.querySelector('.review-context').textContent = row.dataset.reference + ' · ' + row.dataset.payment
    const simulation = row.dataset.isTrial === '1'
    dialog.querySelectorAll('[data-real]').forEach(el => { el.hidden = simulation })
    dialog.querySelectorAll('[data-trial]').forEach(el => { el.hidden = !simulation })
    dialog.showModal()
  }
  if (event.target.closest('[data-dismiss]')) event.target.closest('dialog').close()
  const toggle = event.target.closest('[data-password]')
  if (toggle) {
    const field = document.getElementById(toggle.dataset.password)
    const show = field.type === 'password'
    field.type = show ? 'text' : 'password'
    toggle.setAttribute('aria-pressed', String(show))
    toggle.textContent = show ? toggle.dataset.hide : toggle.dataset.show
  }
})
