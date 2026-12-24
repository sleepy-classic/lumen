import { Art } from './Art';
import { artPalette } from '../lib/catalog';
import { lt, usePlaylistCoverUrl, type LibPlaylist } from '../lib/library';

export function PlaylistCover({
  playlist,
  size = 68,
  radius = 16,
  variant = 'rings',
}: {
  playlist: LibPlaylist;
  size?: number;
  radius?: number;
  variant?: 'rings' | 'orb' | 'waves' | 'sun' | 'prism' | 'grid';
}) {
  const url = usePlaylistCoverUrl(playlist);
  if (url) {
    return (
      <img
        className="playlist-cover-img"
        src={url}
        width={size}
        height={size}
        alt={lt('aria.playlistCover', { name: playlist.name })}
        style={{ width: size, height: size, borderRadius: radius, objectFit: 'cover', flex: 'none' }}
      />
    );
  }
  return <Art seed={playlist.id} palette={artPalette(playlist.id)} size={size} radius={radius} variant={variant} />;
}
