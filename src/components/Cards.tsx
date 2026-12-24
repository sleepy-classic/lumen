import type { ReactNode } from 'react';
import { Link } from './Link';
import { Art, type ArtVariant } from './Art';
import type { MixDef } from '../lib/catalog';
import { artPalette } from '../lib/catalog';
import type { Album } from '../lib/types';
import { useT } from '../lib/i18n';
import { Icon, type IconName } from './Icon';

export function MixCard({ mix }: { mix: MixDef }) {
  const { lang } = useT();
  return (
    <Link to={`/mix/${mix.id}`} className="mix-card glass glass-2">
      <span className="mix-art-wrap">
        <Art seed={mix.id} palette={mix.palette} variant={(mix.artwork as ArtVariant) || 'orb'} />
      </span>
      <span className="mix-title">{mix.title[lang]}</span>
      <span className="mix-sub">{mix.subtitle[lang]}</span>
    </Link>
  );
}

export function AlbumCard({ album }: { album: Album }) {
  return (
    <Link to={`/album/${encodeURIComponent(album.id)}`} className="album-card glass glass-2">
      <span className="album-art-wrap">
        <Art seed={album.id} palette={artPalette(album.id)} cover={album.cover} variant="rings" radius={18} />
      </span>
      <span className="album-title">{album.title}</span>
      <span className="album-artist">{album.artist}</span>
      <span className="lic" title={album.license.name}>
        {album.license.code}
      </span>
    </Link>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: IconName;
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty glass glass-2">
      <span className="empty-glyph" aria-hidden="true">
        <Icon name={icon} size={30} />
      </span>
      <h3 className="empty-title">{title}</h3>
      <p className="empty-body">{body}</p>
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function SectionHead({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="section-head">
      <div>
        <h2 className="section-title">{title}</h2>
        {sub && <p className="section-sub">{sub}</p>}
      </div>
      {action}
    </div>
  );
}
