import { useLocale } from '../i18n'
import { workspace } from '../workspace/store'
import { Icon } from '../components/Icon'

export function ElementsAccess() {
  const locale = useLocale()
  return <button type="button" id="novel-elements-access" className="btn btn-sm elements-access"
    onMouseDown={event => event.preventDefault()}
    onClick={event => workspace.showNovelElements(event.detail === 0)}>
    <Icon name="note" size={15} />{locale === 'id' ? 'Elemen Novel' : 'Novel Elements'}
  </button>
}
