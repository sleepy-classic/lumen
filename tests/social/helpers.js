// Shared helpers for the social tests. Each user gets own device storage and
// identity, while one local backend plays "the server".

import { createMemoryStorage } from '../../src/features/account/core/storage.js';
import { createLibraryAdapter } from '../../src/features/account/core/sync.js';
import { createLocalBackend } from '../../src/features/social/core/backend-local.js';
import { createProfileService } from '../../src/features/social/core/profile.js';
import { createFollowService } from '../../src/features/social/core/follows.js';
import { createActivityService } from '../../src/features/social/core/activity.js';
import { createPlaylistService } from '../../src/features/social/core/playlists.js';
import { createTasteService } from '../../src/features/social/core/taste.js';
import { createCommentService } from '../../src/features/social/core/comments.js';

export function makeIdentity(id, displayName, isGuest = false) {
  let name = displayName;
  return {
    current: () => ({ id, displayName: name, isGuest }),
    setGuestName(next) {
      name = next;
    },
  };
}

export function createSocialWorld() {
  let clock = 1_000_000;
  const now = () => (clock += 1000);
  const serverStorage = createMemoryStorage();
  const backend = createLocalBackend({ storage: serverStorage, now });
  const devices = [];

  function user(id, displayName, options = {}) {
    const storage = options.storage || createMemoryStorage();
    devices.push(storage);
    const identity = makeIdentity(id, displayName, options.isGuest === true);
    const account = { private: false, isPrivateSession: () => account.private };
    const library = createLibraryAdapter(storage);
    let libraryChanges = 0;
    const playlists = createPlaylistService({
      backend,
      identity,
      storage,
      library,
      now,
      shareBase: () => 'https://lumen.test/',
      onLibraryChange: () => {
        libraryChanges += 1;
      },
    });
    const services = {
      id,
      storage,
      identity,
      account,
      library,
      libraryChanges: () => libraryChanges,
      profile: createProfileService({ backend, identity, now }),
      follows: createFollowService({ backend, identity, storage }),
      activity: createActivityService({ backend, identity, account, now }),
      playlists,
      taste: createTasteService({ backend, identity, account, storage, now }),
      comments: createCommentService({ backend, identity, storage, now }),
    };
    return services;
  }

  return { backend, serverStorage, now, user, clock: () => clock };
}
