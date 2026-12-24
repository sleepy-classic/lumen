import { Link } from '../components/Link';
import { Icon } from '../components/Icon';
import { EmptyState } from '../components/Cards';
import { useT } from '../lib/i18n';

export function NotFound() {
  const { t } = useT();
  return (
    <div className="page">
      <EmptyState
        icon="moon"
        title={t('notFoundTitle')}
        body={t('notFoundBody')}
        action={
          <Link to="/" className="btn btn-primary">
            <Icon name="home" size={18} />
            <span>{t('notFoundHome')}</span>
          </Link>
        }
      />
    </div>
  );
}
