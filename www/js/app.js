(() => {
      'use strict';

      /* ================= CONSTANTS & STORAGE KEYS ================= */
      const STORAGE_KEYS = {
        THEME: 'larklite_theme_v1',
        FAVORITES: 'larklite_favorites_v1',
        PLAYLISTS: 'larklite_playlists_v1',
        EQ: 'larklite_eq_v1',
        MUSIC_SORT: 'larklite_music_sort_v1',
        HIDDEN: 'larklite_hidden_tracks_v1',
        FONT_SIZE: 'larklite_font_size_v1',
        AUTOPLAY: 'larklite_autoplay_v1'
      };

      const THEMES = [
        { id: 'yellow', name: 'Amarillo Lark', hex: '#FACC15', rgb: '250, 204, 21' },
        { id: 'cyan', name: 'Cian Neón', hex: '#38BDF8', rgb: '56, 189, 248' },
        { id: 'emerald', name: 'Verde Esmeralda', hex: '#10B981', rgb: '16, 185, 129' },
        { id: 'crimson', name: 'Rojo Carmesí', hex: '#F43F5E', rgb: '244, 63, 94' },
        { id: 'violet', name: 'Violeta', hex: '#A855F7', rgb: '168, 85, 247' }
      ];

      const EQ_BANDS = [
        { freq: 60, label: '60Hz', type: 'lowshelf' },
        { freq: 230, label: '230Hz', type: 'peaking' },
        { freq: 910, label: '910Hz', type: 'peaking' },
        { freq: 3600, label: '3.6kHz', type: 'peaking' },
        { freq: 14000, label: '14kHz', type: 'highshelf' }
      ];

      const EQ_PRESETS = {
        Normal: [0, 0, 0, 0, 0],
        'Bass Boost': [7, 5, 1, 0, 1],
        Pop: [-1, 3, 5, 3, -1],
        Rock: [5, 2, -2, 3, 5],
        Vocal: [-3, -1, 4, 5, 2]
      };

      const VIDEO_SPEEDS = [0.75, 1.0, 1.25, 1.5, 2.0];

      /* ================= STATE ================= */
      const state = {
        tracks: [], // { id, name, title, artist, type: 'audio'|'video', ext, url, duration, size }
        musicSort: loadJSON(STORAGE_KEYS.MUSIC_SORT, 'library'),
        musicFilter: 'all',
        hiddenTrackIds: new Set(loadJSON(STORAGE_KEYS.HIDDEN, [])),
        fontSize: loadJSON(STORAGE_KEYS.FONT_SIZE, 'normal'),
        autoplay: loadJSON(STORAGE_KEYS.AUTOPLAY, true),
        audioSpeedIndex: 0,
        favorites: new Set(loadJSON(STORAGE_KEYS.FAVORITES, [])),
        playlists: loadJSON(STORAGE_KEYS.PLAYLISTS, []), // [{ id, name, trackIds: [] }]
        activePlaylistView: 'favorites', // 'favorites' or playlist.id
        currentTrackId: null,
        currentQueue: [],
        isPlaying: false,
        shuffle: false,
        repeat: 'none', // 'none' | 'all' | 'one'
        eqGains: loadJSON(STORAGE_KEYS.EQ, { preset: 'Normal', gains: [0, 0, 0, 0, 0] }),
        sleepTimerId: null,
        sleepRemainingSec: 0,
        videoSpeedIdx: 1,
        videoLocked: false,
        videoHudVisible: true,
        modalTargetTrackId: null,
        selectionContext: null,
        selectedTrackIds: new Set()
      };
      const loadedTrackIds = new Set();

      /* ================= DOM REFS ================= */
      const audioEl = document.getElementById('audioEl');
      const videoEl = document.getElementById('videoEl');
      const fileInput = document.getElementById('fileInput');
      const toastEl = document.getElementById('toast');
      const mediaLibrary = window.Capacitor?.registerPlugin?.('MediaLibrary') || null;
      const nativePlayback = window.Capacitor?.registerPlugin?.('NativePlayback') || null;
      let nativePlaybackActive = false;
      let nativePlaybackDuration = 0;

      /* ================= HELPERS ================= */
      function loadJSON(key, fallback) {
        try {
          const raw = localStorage.getItem(key);
          return raw ? JSON.parse(raw) : fallback;
        } catch {
          return fallback;
        }
      }

      const saveTimers = new Map();
      function saveJSON(key, val) {
        clearTimeout(saveTimers.get(key));
        saveTimers.set(key, setTimeout(() => {
          try { localStorage.setItem(key, JSON.stringify(val)); }
          catch (e) { console.warn('localStorage error:', e); }
        }, 500));
      }

      function showToast(msg) {
        toastEl.textContent = msg;
        toastEl.classList.add('show');
        clearTimeout(showToast._t);
        showToast._t = setTimeout(() => toastEl.classList.remove('show'), 2500);
      }

      function formatTime(sec) {
        if (!Number.isFinite(sec) || sec < 0) return '0:00';
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return `${m}:${s < 10 ? '0' : ''}${s}`;
      }

      function parseFilename(filename) {
        const dotIdx = filename.lastIndexOf('.');
        const ext = dotIdx > -1 ? filename.slice(dotIdx + 1).toLowerCase() : '';
        const base = dotIdx > -1 ? filename.slice(0, dotIdx) : filename;
        const parts = base.split(' - ');
        if (parts.length >= 2) {
          return {
            artist: parts[0].trim(),
            title: parts.slice(1).join(' - ').trim(),
            ext
          };
        }
        return {
          artist: 'Archivo Local',
          title: base.trim(),
          ext
        };
      }

      function makeTrackId(name, size) {
        return `${name}__${size}`;
      }

      const MAX_ID3_TAG_BYTES = 4 * 1024 * 1024;
      const MAX_ID3_METADATA_BYTES = 512 * 1024;
      const MAX_COVER_BYTES = 2 * 1024 * 1024;

      function decodeBase64Bytes(value) {
        const binary = atob(value || '');
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return bytes.buffer;
      }

      async function readID3TagBuffer(track, sourceFile = null, includeArtwork = false) {
        if (sourceFile?.slice) {
          const head = new Uint8Array(await sourceFile.slice(0, 10).arrayBuffer());
          if (head.length < 10 || head[0] !== 0x49 || head[1] !== 0x44 || head[2] !== 0x33) return head.buffer;
          const tagSize = ((head[6] & 0x7f) << 21) | ((head[7] & 0x7f) << 14) | ((head[8] & 0x7f) << 7) | (head[9] & 0x7f);
          const limit = includeArtwork ? MAX_ID3_TAG_BYTES : MAX_ID3_METADATA_BYTES;
          const length = Math.min(sourceFile.size || 10 + tagSize, 10 + Math.min(tagSize, limit));
          return sourceFile.slice(0, length).arrayBuffer();
        }
        if (track.deviceFile && track.nativeUri && mediaLibrary?.readMp3Tag) {
          const result = await mediaLibrary.readMp3Tag({ uri: track.nativeUri, includeArtwork });
          return decodeBase64Bytes(result.data || '');
        }
        return new ArrayBuffer(0);
      }

      function syncSafeSize(bytes, offset) {
        return ((bytes[offset] & 0x7f) << 21) | ((bytes[offset + 1] & 0x7f) << 14)
          | ((bytes[offset + 2] & 0x7f) << 7) | (bytes[offset + 3] & 0x7f);
      }

      function decodeID3Text(bytes, encoding) {
        let decoderName = 'iso-8859-1';
        if (encoding === 1) decoderName = 'utf-16';
        else if (encoding === 2) decoderName = 'utf-16be';
        else if (encoding === 3) decoderName = 'utf-8';
        try {
          return new TextDecoder(decoderName).decode(bytes).replace(/\u0000+$/g, '').trim();
        } catch {
          return new TextDecoder().decode(bytes).replace(/\u0000+$/g, '').trim();
        }
      }

      function textFrameValue(bytes) {
        if (!bytes.length) return '';
        const encoding = bytes[0];
        let end = bytes.length;
        if (encoding === 1 || encoding === 2) {
          for (let i = 1; i + 1 < bytes.length; i += 2) {
            if (bytes[i] === 0 && bytes[i + 1] === 0) { end = i; break; }
          }
        } else {
          const zero = bytes.indexOf(0, 1);
          if (zero >= 0) end = zero;
        }
        return decodeID3Text(bytes.subarray(1, end), encoding).split('\u0000')[0].trim();
      }

      function parseID3Picture(bytes, version) {
        if (bytes.length < 5) return null;
        const encoding = bytes[0];
        let cursor = 1;
        let mime = 'image/jpeg';
        if (version === 2) {
          const format = String.fromCharCode(bytes[cursor], bytes[cursor + 1], bytes[cursor + 2]).toUpperCase();
          mime = format === 'PNG' ? 'image/png' : 'image/jpeg';
          cursor += 3;
        } else {
          const mimeEnd = bytes.indexOf(0, cursor);
          if (mimeEnd < 0) return null;
          mime = new TextDecoder('iso-8859-1').decode(bytes.subarray(cursor, mimeEnd)) || mime;
          cursor = mimeEnd + 1;
        }
        if (cursor >= bytes.length) return null;
        const pictureType = bytes[cursor++];
        if (encoding === 1 || encoding === 2) {
          while (cursor + 1 < bytes.length && !(bytes[cursor] === 0 && bytes[cursor + 1] === 0)) cursor += 2;
          cursor += 2;
        } else {
          const descriptionEnd = bytes.indexOf(0, cursor);
          cursor = descriptionEnd < 0 ? bytes.length : descriptionEnd + 1;
        }
        if (cursor >= bytes.length || bytes.length - cursor > MAX_COVER_BYTES) return null;
        const imageBytes = bytes.subarray(cursor);
        if (!(mime.startsWith('image/') || imageBytes[0] === 0xff || imageBytes[0] === 0x89)) return null;
        return { blob: new Blob([imageBytes], { type: mime }), pictureType };
      }

      function removeID3Unsynchronization(bytes) {
        const result = new Uint8Array(bytes.length);
        let length = 0;
        for (let i = 0; i < bytes.length; i++) {
          result[length++] = bytes[i];
          if (bytes[i] === 0xff && bytes[i + 1] === 0x00) i++;
        }
        return result.subarray(0, length);
      }

      function parseID3(buffer, includeArtwork = false) {
        const bytes = new Uint8Array(buffer);
        const result = { title: '', artist: '', album: '', cover: null };
        if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return result;
        const version = bytes[3];
        if (version < 2 || version > 4) return result;
        const tagSize = Math.min(syncSafeSize(bytes, 6), Math.max(0, bytes.length - 10));
        let cursor = 10;
        let tagEnd = 10 + tagSize;
        if (version >= 3 && (bytes[5] & 0x40) && cursor + 4 <= tagEnd) {
          const extendedSize = version === 4
            ? syncSafeSize(bytes, cursor)
            : ((bytes[cursor] * 0x1000000) + (bytes[cursor + 1] << 16) + (bytes[cursor + 2] << 8) + bytes[cursor + 3]);
          cursor = version === 4 ? cursor + extendedSize : cursor + 4 + extendedSize;
          if (cursor > tagEnd) return result;
        }
        if (version === 4 && (bytes[5] & 0x10)) tagEnd = Math.max(cursor, tagEnd - 10);
        const textIds = version === 2
          ? { TT2: 'title', TP1: 'artist', TAL: 'album' }
          : { TIT2: 'title', TPE1: 'artist', TALB: 'album' };
        while (cursor < tagEnd) {
          const headerSize = version === 2 ? 6 : 10;
          if (cursor + headerSize > tagEnd || bytes[cursor] === 0) break;
          const idLength = version === 2 ? 3 : 4;
          const frameId = String.fromCharCode(...bytes.subarray(cursor, cursor + idLength));
          const frameFlags = version === 2 ? 0 : bytes[cursor + 9];
          let frameSize = version === 2
            ? (bytes[cursor + 3] << 16) | (bytes[cursor + 4] << 8) | bytes[cursor + 5]
            : (version === 4 ? syncSafeSize(bytes, cursor + 4)
              : ((bytes[cursor + 4] * 0x1000000) + (bytes[cursor + 5] << 16) + (bytes[cursor + 6] << 8) + bytes[cursor + 7]));
          if (!frameId.trim() || frameSize <= 0 || frameSize > tagEnd - cursor - headerSize) break;
          if ((version === 3 && (frameFlags & 0xc0)) || (version === 4 && (frameFlags & 0x0c))) {
            cursor += headerSize + frameSize;
            continue;
          }
          const payloadStart = cursor + headerSize;
          let payload = bytes.subarray(payloadStart, payloadStart + frameSize);
          if ((bytes[5] & 0x80) && (textIds[frameId] || (includeArtwork && (frameId === 'APIC' || frameId === 'PIC')))) {
            payload = removeID3Unsynchronization(payload);
          }
          const field = textIds[frameId];
          if (field && !result[field]) result[field] = textFrameValue(payload);
          if (includeArtwork && (frameId === 'APIC' || frameId === 'PIC')) {
            const picture = parseID3Picture(payload, version);
            if (picture && (!result.cover || picture.pictureType === 3)) result.cover = picture;
          }
          cursor = payloadStart + frameSize;
        }
        return result;
      }

      function blobToDataUrl(blob) {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(reader.error || new Error('No se pudo leer la carátula'));
          reader.readAsDataURL(blob);
        });
      }

      async function prepareArtwork(blob) {
        try {
          const bitmap = await createImageBitmap(blob);
          const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(bitmap.width * scale));
          canvas.height = Math.max(1, Math.round(bitmap.height * scale));
          const context = canvas.getContext('2d');
          context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          bitmap.close?.();
          const optimized = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.84));
          const finalBlob = optimized || blob;
          return { blob: finalBlob, dataUrl: await blobToDataUrl(finalBlob) };
        } catch {
          return { blob, dataUrl: await blobToDataUrl(blob) };
        }
      }

      async function ensureTrackMetadata(track, includeArtwork = false, sourceFile = null) {
        if (track.ext !== 'MP3') return;
        if (track.metadataPromise) {
          await track.metadataPromise;
          if (includeArtwork && !track.artworkLoaded) return ensureTrackMetadata(track, true, sourceFile);
          return;
        }
        if (track.metadataLoaded && (!includeArtwork || track.artworkLoaded)) return;
        track.metadataPromise = (async () => {
          try {
            const data = await readID3TagBuffer(track, sourceFile || track.sourceFile, includeArtwork);
            const metadata = parseID3(data, includeArtwork);
            if (metadata.title) track.title = metadata.title;
            if (metadata.artist) track.artist = metadata.artist;
            if (metadata.album) track.album = metadata.album;
            track.metadataLoaded = true;
            if (includeArtwork) {
              track.artworkLoaded = true;
              if (metadata.cover) {
                const artwork = await prepareArtwork(metadata.cover.blob);
                if (track.artworkUrl) URL.revokeObjectURL(track.artworkUrl);
                track.artworkUrl = URL.createObjectURL(artwork.blob);
                track.artworkData = artwork.dataUrl;
              }
            }
          } catch (error) {
            track.metadataLoaded = true;
            if (includeArtwork) track.artworkLoaded = true;
            console.debug('No se pudieron leer las etiquetas ID3:', track.name, error);
          } finally {
            track.metadataPromise = null;
          }
        })();
        await track.metadataPromise;
      }

      async function runWithConcurrency(items, limit, task) {
        let cursor = 0;
        const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
          while (cursor < items.length) {
            const index = cursor++;
            await task(items[index]);
          }
        });
        await Promise.all(workers);
      }

      /* ================= INDEXEDDB PERSISTENCE ================= */
      const DB_NAME = 'LarkLiteMediaDB';
      const DB_STORE = 'files';

      function openMediaDB() {
        return new Promise((resolve, reject) => {
          if (!('indexedDB' in window)) return reject(new Error('No IndexedDB'));
          const req = indexedDB.open(DB_NAME, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(DB_STORE)) {
              db.createObjectStore(DB_STORE, { keyPath: 'id' });
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      }

      async function persistFileToDB(id, fileOrBlob, name, type, size) {
        try {
          const db = await openMediaDB();
          const tx = db.transaction(DB_STORE, 'readwrite');
          tx.objectStore(DB_STORE).put({ id, blob: fileOrBlob, name, type, size });
        } catch {
          // Graceful fallback: session-only if quota exceeded or private mode
        }
      }

      async function removeFileFromDB(id) {
        try {
          const db = await openMediaDB();
          await new Promise((resolve, reject) => {
            const tx = db.transaction(DB_STORE, 'readwrite');
            tx.objectStore(DB_STORE).delete(id);
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
          });
          db.close();
        } catch (error) {
          console.warn('No se pudo quitar el archivo de la biblioteca local:', error);
          throw error;
        }
      }

      async function restoreFilesFromDB() {
        try {
          const db = await openMediaDB();
          const tx = db.transaction(DB_STORE, 'readonly');
          const req = tx.objectStore(DB_STORE).getAll();
          const records = await new Promise((resolve, reject) => {
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
          });
          await runWithConcurrency(records, 3, rec => addMediaFile(rec.blob, rec.name, rec.type, rec.size, false));
          if (records.length) renderAllLists();
          db.close();
        } catch {}
      }

      /* ================= THEME SYSTEM ================= */
      const themeSwatches = document.getElementById('themeSwatches');
      const settingsOverlay = document.getElementById('settingsOverlay');

      function openSettings(sectionId = '') {
        settingsOverlay.classList.add('open');
        settingsOverlay.setAttribute('aria-hidden', 'false');
        if (sectionId) setTimeout(() => document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
      }
      function closeSettings() {
        settingsOverlay.classList.remove('open');
        settingsOverlay.setAttribute('aria-hidden', 'true');
      }
      document.getElementById('openSettingsBtn').addEventListener('click', () => openSettings());
      document.getElementById('closeSettingsBtn').addEventListener('click', closeSettings);
      settingsOverlay.addEventListener('click', event => { if (event.target === settingsOverlay) closeSettings(); });
      document.addEventListener('keydown', event => { if (event.key === 'Escape' && settingsOverlay.classList.contains('open')) closeSettings(); });
      document.getElementById('headerSearchBtn').addEventListener('click', () => {
        const activeTab = document.querySelector('.tab-view.active');
        const search = activeTab?.querySelector('.search-input');
        if (search) { search.focus(); search.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        else document.getElementById('searchMusic').focus();
      });

      function applyTheme(themeId) {
        const theme = THEMES.find(t => t.id === themeId) || THEMES[0];
        document.documentElement.style.setProperty('--accent-color', theme.hex);
        document.documentElement.style.setProperty('--accent-rgb', theme.rgb);
        localStorage.setItem(STORAGE_KEYS.THEME, theme.id);
        renderThemeSwatches(theme.id);
        const currentTrack = state.tracks.find(track => track.id === state.currentTrackId);
        if (currentTrack?.type === 'audio') updateMediaSession(currentTrack);
      }

      function renderThemeSwatches(activeId) {
        themeSwatches.innerHTML = '';
        THEMES.forEach(t => {
          const btn = document.createElement('button');
          btn.className = `theme-swatch-btn ${t.id === activeId ? 'active' : ''}`;
          btn.innerHTML = `<span class="swatch-dot" style="background:${t.hex}"></span><span>${t.name}</span>`;
          btn.addEventListener('click', () => {
            applyTheme(t.id);
            showToast(`Tema: ${t.name}`);
          });
          themeSwatches.appendChild(btn);
        });
      }

      document.getElementById('createWidgetBtn')?.addEventListener('click', () => {
        if (window.AndroidBridge?.pinHomeScreenWidget) window.AndroidBridge.pinHomeScreenWidget();
        else showToast('En Android, agrega LarkLite desde la lista de widgets de la pantalla de inicio.');
      });

      document.getElementById('toggleFloatingPlayerBtn')?.addEventListener('click', () => {
        if (window.AndroidBridge?.toggleFloatingPlayer) window.AndroidBridge.toggleFloatingPlayer();
        else showToast('El Mini Panel flotante está disponible en Android.');
      });
      document.getElementById('rescanMediaBtn')?.addEventListener('click', loadDownloadsFromDevice);
      const fontSizeOptions = document.querySelectorAll('[data-font-size]');
      function applyFontSize(value) {
        state.fontSize = ['compact', 'normal', 'large'].includes(value) ? value : 'normal';
        document.body.classList.remove('list-font-compact', 'list-font-large');
        if (state.fontSize !== 'normal') document.body.classList.add(`list-font-${state.fontSize}`);
        fontSizeOptions.forEach(button => button.classList.toggle('active', button.dataset.fontSize === state.fontSize));
        saveJSON(STORAGE_KEYS.FONT_SIZE, state.fontSize);
      }
      fontSizeOptions.forEach(button => button.addEventListener('click', () => applyFontSize(button.dataset.fontSize)));
      applyFontSize(state.fontSize);

      const hiddenTracksList = document.getElementById('hiddenTracksList');
      function renderHiddenTracks() {
        hiddenTracksList.innerHTML = '';
        const hidden = state.tracks.filter(track => state.hiddenTrackIds.has(track.id));
        if (!hidden.length) {
          hiddenTracksList.innerHTML = '<p class="settings-description">No tienes pistas ocultas.</p>';
          return;
        }
        hidden.forEach(track => {
          const row = document.createElement('div');
          row.className = 'hidden-track-row';
          const title = document.createElement('span');
          title.textContent = track.title;
          const restore = document.createElement('button');
          restore.type = 'button'; restore.textContent = 'Restaurar';
          restore.addEventListener('click', () => {
            state.hiddenTrackIds.delete(track.id);
            saveJSON(STORAGE_KEYS.HIDDEN, [...state.hiddenTrackIds]);
            renderHiddenTracks(); renderAllLists();
          });
          row.append(title, restore); hiddenTracksList.appendChild(row);
        });
      }
      document.getElementById('toggleHiddenTracksBtn').addEventListener('click', () => {
        const show = hiddenTracksList.hidden;
        hiddenTracksList.hidden = !show;
        renderHiddenTracks();
      });
      document.getElementById('exportBackupBtn').addEventListener('click', () => {
        const backup = { app: 'LarkLite', version: 1, createdAt: new Date().toISOString(), favorites: [...state.favorites], playlists: state.playlists };
        const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
        const link = document.createElement('a'); link.href = url; link.download = `larklite-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast('Respaldo exportado');
      });
      const backupFileInput = document.getElementById('backupFileInput');
      document.getElementById('importBackupBtn').addEventListener('click', () => backupFileInput.click());
      backupFileInput.addEventListener('change', async () => {
        const file = backupFileInput.files?.[0]; backupFileInput.value = '';
        if (!file) return;
        try {
          const backup = JSON.parse(await file.text());
          if (backup.app !== 'LarkLite' || !Array.isArray(backup.favorites) || !Array.isArray(backup.playlists)) throw new Error('invalid');
          state.favorites = new Set(backup.favorites.filter(id => typeof id === 'string'));
          state.playlists = backup.playlists.filter(item => item && typeof item.id === 'string' && typeof item.name === 'string' && Array.isArray(item.trackIds))
            .map(item => ({ id: item.id, name: item.name.slice(0, 36), trackIds: item.trackIds.filter(id => typeof id === 'string') }));
          saveJSON(STORAGE_KEYS.FAVORITES, [...state.favorites]); saveJSON(STORAGE_KEYS.PLAYLISTS, state.playlists);
          renderAllLists(); showToast('Respaldo importado');
        } catch { showToast('El archivo de respaldo no es válido'); }
      });
      const autoplayToggle = document.getElementById('autoplayToggle');
      autoplayToggle.checked = Boolean(state.autoplay);
      autoplayToggle.addEventListener('change', () => {
        state.autoplay = autoplayToggle.checked;
        saveJSON(STORAGE_KEYS.AUTOPLAY, state.autoplay);
        showToast(state.autoplay ? 'Continuación automática activada' : 'Continuación automática desactivada');
      });

      /* ================= NAVIGATION TABS ================= */
      const navBtns = document.querySelectorAll('.nav-btn');
      const tabViews = document.querySelectorAll('.tab-view');

      function switchTab(tabName) {
        navBtns.forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
        tabViews.forEach(v => v.classList.toggle('active', v.id === `tab-${tabName}`));
        if (tabName !== 'videos') closeVideoPlayer(true);
      }

      document.addEventListener('visibilitychange', () => {
        document.body.classList.toggle('app-hidden', document.hidden);
        if (!document.hidden) {
          if (!nativePlaybackActive && audioEl.duration) {
            const pct = audioEl.currentTime / audioEl.duration * 100;
            fpSeek.value = pct;
            document.getElementById('miniProgressFill').style.width = `${pct}%`;
            document.getElementById('fpCurrentTime').textContent = formatTime(audioEl.currentTime);
          }
        }
      });

      navBtns.forEach(btn => {
        btn.addEventListener('click', () => switchTab(btn.dataset.tab));
      });

      /* ================= WEB AUDIO EQUALIZER ================= */
      let audioCtx = null;
      let eqFilters = [];
      let eqCompressor = null;
      let audioSource = null;
      let videoSource = null;

      function initWebAudio(mediaElement = audioEl) {
        try {
          if (!audioCtx) {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return;
            try {
              audioCtx = new Ctx({ latencyHint: 'playback' });
            } catch {
              audioCtx = new Ctx();
            }
            eqFilters = EQ_BANDS.map((band, idx) => {
              const filter = audioCtx.createBiquadFilter();
              filter.type = band.type;
              filter.frequency.value = band.freq;
              filter.Q.value = 1.1;
              filter.gain.value = state.eqGains.gains[idx] || 0;
              return filter;
            });
            for (let i = 0; i < eqFilters.length - 1; i++) {
              eqFilters[i].connect(eqFilters[i + 1]);
            }
            eqCompressor = audioCtx.createDynamicsCompressor();
            eqCompressor.threshold.value = -1;
            eqCompressor.knee.value = 0;
            eqCompressor.ratio.value = 1;
            eqCompressor.attack.value = 0.003;
            eqCompressor.release.value = 0.2;
            updateEqCompressor(state.eqGains.gains);
            eqFilters[eqFilters.length - 1].connect(eqCompressor);
            eqCompressor.connect(audioCtx.destination);
          }

          if (mediaElement === audioEl && !audioSource) {
            audioSource = audioCtx.createMediaElementSource(audioEl);
            audioSource.connect(eqFilters[0]);
          }
          if (mediaElement === videoEl && !videoSource) {
            videoSource = audioCtx.createMediaElementSource(videoEl);
            videoSource.connect(eqFilters[0]);
          }

          if (audioCtx.state === 'suspended') {
            audioCtx.resume();
          }
        } catch (err) {
          console.warn('Web Audio EQ fallback:', err);
        }
      }

      function isEqActive() {
        return state.eqGains.gains.some(gain => Number(gain) !== 0);
      }

      function applyEqGains(gains, presetName = 'Personalizado') {
        state.eqGains = { preset: presetName, gains: [...gains] };
        saveJSON(STORAGE_KEYS.EQ, state.eqGains);
        eqFilters.forEach((f, idx) => {
          if (f && f.gain) f.gain.value = gains[idx];
        });
        updateEqCompressor(gains);
        renderEqUI();
      }

      function updateEqCompressor(gains) {
        if (!eqCompressor) return;
        const hasBoost = gains.some(gain => gain > 0);
        eqCompressor.ratio.setTargetAtTime(hasBoost ? 8 : 1, audioCtx.currentTime, 0.04);
      }

      function renderEqUI() {
        const presetsEl = document.getElementById('eqPresets');
        const gridEl = document.getElementById('eqSlidersGrid');
        const labelEl = document.getElementById('eqPresetLabel');
        labelEl.textContent = state.eqGains.preset;

        presetsEl.innerHTML = '';
        Object.keys(EQ_PRESETS).forEach(name => {
          const btn = document.createElement('button');
          btn.className = `pill-btn ${state.eqGains.preset === name ? 'active' : ''}`;
          btn.textContent = name;
          btn.addEventListener('click', () => {
            if (name !== 'Normal') initWebAudio();
            applyEqGains(EQ_PRESETS[name], name);
          });
          presetsEl.appendChild(btn);
        });

        gridEl.innerHTML = '';
        EQ_BANDS.forEach((band, idx) => {
          const gain = state.eqGains.gains[idx] || 0;
          const col = document.createElement('div');
          col.className = 'eq-band';
          col.innerHTML = `
            <span class="eq-db" id="eqDb${idx}">${gain > 0 ? '+' : ''}${gain}dB</span>
            <div class="eq-range-wrap">
              <input type="range" class="eq-range" min="-12" max="12" step="1" value="${gain}" data-idx="${idx}" aria-label="${band.label}" />
            </div>
            <span class="eq-freq">${band.label}</span>
          `;
          const range = col.querySelector('input');
          range.addEventListener('input', (e) => {
            initWebAudio();
            const val = parseInt(e.target.value, 10);
            const nextGains = [...state.eqGains.gains];
            nextGains[idx] = val;
            document.getElementById(`eqDb${idx}`).textContent = `${val > 0 ? '+' : ''}${val}dB`;
            if (eqFilters[idx]) eqFilters[idx].gain.value = val;
            updateEqCompressor(nextGains);
            state.eqGains = { preset: 'Personalizado', gains: nextGains };
            document.getElementById('eqPresetLabel').textContent = 'Personalizado';
            document.querySelectorAll('#eqPresets .pill-btn').forEach(p => p.classList.remove('active'));
            saveJSON(STORAGE_KEYS.EQ, state.eqGains);
          });
          gridEl.appendChild(col);
        });
      }

      /* ================= SLEEP TIMER ================= */
      const sleepBtns = document.querySelectorAll('.sleep-btn');
      const sleepStatusText = document.getElementById('sleepStatusText');
      const cancelSleepBtn = document.getElementById('cancelSleepBtn');

      function startSleepTimer(mins) {
        clearInterval(state.sleepTimerId);
        state.sleepRemainingSec = mins * 60;
        sleepBtns.forEach(b => b.classList.toggle('active', Number(b.dataset.mins) === mins));
        cancelSleepBtn.style.display = 'inline-flex';
        updateSleepStatus();

        state.sleepTimerId = setInterval(() => {
          state.sleepRemainingSec--;
          if (state.sleepRemainingSec <= 0) {
            cancelSleepTimer();
            pauseCurrentMedia();
            showToast('Temporizador finalizado: reproducción pausada');
          } else {
            updateSleepStatus();
          }
        }, 1000);
        showToast(`Temporizador activado: ${mins} minutos`);
      }

      function cancelSleepTimer() {
        clearInterval(state.sleepTimerId);
        state.sleepTimerId = null;
        state.sleepRemainingSec = 0;
        sleepBtns.forEach(b => b.classList.remove('active'));
        cancelSleepBtn.style.display = 'none';
        sleepStatusText.textContent = 'Temporizador desactivado';
      }

      function updateSleepStatus() {
        const m = Math.floor(state.sleepRemainingSec / 60);
        const s = state.sleepRemainingSec % 60;
        sleepStatusText.textContent = `Se pausará en ${m}:${s < 10 ? '0' : ''}${s}`;
      }

      sleepBtns.forEach(btn => {
        btn.addEventListener('click', () => startSleepTimer(Number(btn.dataset.mins)));
      });
      cancelSleepBtn.addEventListener('click', cancelSleepTimer);

      /* ================= FILE LOADING ================= */
      document.getElementById('uploadBtnMusic').addEventListener('click', () => fileInput.click());
      document.getElementById('uploadBtnVideo').addEventListener('click', () => fileInput.click());

      fileInput.addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        if (!files.length) return;
        let added = 0;
        await runWithConcurrency(files, 3, async file => {
          if (await addMediaFile(file, file.name, file.type, file.size, true)) added++;
        });
        fileInput.value = '';
        renderAllLists();
        if (added > 0) showToast(`${added} archivo(s) cargado(s)`);
      });

      async function addMediaFile(blob, name, mimeType, size, shouldPersist) {
        const parsed = parseFilename(name);
        const isVideo = (mimeType && mimeType.startsWith('video/')) || parsed.ext === 'mp4';
        const trackType = isVideo ? 'video' : 'audio';
        const id = makeTrackId(name, size);

        if (loadedTrackIds.has(id)) return false;

        const url = URL.createObjectURL(blob);
        const track = {
          id,
          name,
          title: parsed.title,
          artist: parsed.artist,
          type: trackType,
          ext: parsed.ext.toUpperCase() || (isVideo ? 'MP4' : 'AUDIO'),
          url,
          sourceFile: blob,
          folder: blob.webkitRelativePath?.includes('/') ? blob.webkitRelativePath.split('/').slice(0, -1).join('/') : 'Archivos seleccionados',
          album: 'Álbum desconocido',
          artworkUrl: null,
          artworkData: null,
          metadataLoaded: false,
          artworkLoaded: false,
          duration: 0,
          size
        };

        state.tracks.push(track);
        loadedTrackIds.add(id);

        if (shouldPersist) {
          persistFileToDB(id, blob, name, mimeType, size);
        }
        if (track.type === 'audio') await ensureTrackMetadata(track, false, blob);
        return true;
      }

      async function addDeviceMediaFile(file) {
        const name = file.name || 'Archivo multimedia';
        const mimeType = file.mimeType || '';
        const size = Number(file.size) || 0;
        const parsed = parseFilename(name);
        const isVideo = mimeType.startsWith('video/') || parsed.ext === 'mp4';
        const id = makeTrackId(name, size);
        if (loadedTrackIds.has(id)) return false;
        const mediaUrl = window.Capacitor?.convertFileSrc ? window.Capacitor.convertFileSrc(file.url) : file.url;

        const track = {
          id,
          name,
          title: parsed.title,
          artist: parsed.artist,
          type: isVideo ? 'video' : 'audio',
          ext: parsed.ext.toUpperCase() || (isVideo ? 'MP4' : 'AUDIO'),
          url: mediaUrl,
          nativeUri: file.url,
          deviceFile: true,
          folder: file.folder || 'Download',
          album: 'Álbum desconocido',
          artworkUrl: null,
          artworkData: null,
          metadataLoaded: false,
          artworkLoaded: false,
          duration: 0,
          size
        };
        state.tracks.push(track);
        loadedTrackIds.add(id);
        if (track.type === 'audio') await ensureTrackMetadata(track, false);
        return true;
      }

      let askedAllFilesAccess = false;
      let waitingForAllFilesAccess = false;
      async function loadDownloadsFromDevice() {
        if (!mediaLibrary || !window.Capacitor?.isNativePlatform?.() || window.Capacitor.getPlatform() !== 'android') return;
        try {
          const result = await mediaLibrary.listDownloads();
          if (result.needsAccess) {
            if (!askedAllFilesAccess) {
              askedAllFilesAccess = true;
              waitingForAllFilesAccess = true;
              await mediaLibrary.openAllFilesSettings();
              showToast('Activa “Permitir administrar todos los archivos” y vuelve a LarkLite');
            } else {
              showToast('Activa el acceso a archivos en Ajustes para leer Download');
            }
            return;
          }
          const files = result.files || [];
          let added = 0;
          await runWithConcurrency(files, 3, async file => { if (await addDeviceMediaFile(file)) added++; });
          waitingForAllFilesAccess = false;
          renderAllLists();
          if (added > 0) showToast(`${added} archivo(s) encontrados en Download`);
        } catch (error) {
          console.warn('No se pudo cargar la carpeta Download:', error);
          waitingForAllFilesAccess = false;
          showToast('No se pudo leer Download; revisa el permiso de archivos');
        }
      }

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && waitingForAllFilesAccess) {
          waitingForAllFilesAccess = false;
          loadDownloadsFromDevice();
        }
      });

      function updateTrackDuration(track, duration) {
        if (!Number.isFinite(duration) || duration <= 0) return;
        if (Math.abs((track.duration || 0) - duration) < 0.5) return;
        track.duration = duration;
        const card = Array.from(document.querySelectorAll('.track-card'))
          .find(item => item.dataset.trackId === track.id);
        const meta = card?.querySelector('.track-meta');
        if (!meta) return;
        let durationLabel = meta.querySelector('[data-duration]');
        if (!durationLabel) {
          durationLabel = document.createElement('span');
          durationLabel.dataset.duration = 'true';
          meta.append(' • ', durationLabel);
        }
        durationLabel.textContent = formatTime(duration);
      }

      /* ================= SEARCH INPUTS ================= */
      function bindSearch(inputId, clearId, renderFn) {
        const input = document.getElementById(inputId);
        const clearBtn = document.getElementById(clearId);
        input.addEventListener('input', () => {
          clearBtn.classList.toggle('visible', input.value.length > 0);
          renderFn();
        });
        clearBtn.addEventListener('click', () => {
          input.value = '';
          clearBtn.classList.remove('visible');
          renderFn();
          input.focus();
        });
      }

      bindSearch('searchMusic', 'clearMusic', renderMusicList);
      document.querySelectorAll('[data-music-filter]').forEach(button => {
        button.addEventListener('click', () => {
          state.musicFilter = button.dataset.musicFilter;
          document.querySelectorAll('[data-music-filter]').forEach(tab => {
            const active = tab === button;
            tab.classList.toggle('active', active);
            tab.setAttribute('aria-selected', String(active));
          });
          renderMusicList();
        });
      });
      const musicSort = document.getElementById('musicSort');
      musicSort.value = ['library', 'title', 'artist'].includes(state.musicSort) ? state.musicSort : 'library';
      musicSort.addEventListener('change', () => {
        state.musicSort = musicSort.value;
        saveJSON(STORAGE_KEYS.MUSIC_SORT, state.musicSort);
        renderMusicList();
      });
      bindSearch('searchVideos', 'clearVideos', renderVideoList);
      bindSearch('searchPlaylists', 'clearPlaylists', renderActivePlaylist);

      /* ================= RENDER LISTS ================= */
      function createTrackCard(track, queueIds, playlistContextId = null, listContext = '') {
        const isCurrent = state.currentTrackId === track.id;
        const isFav = state.favorites.has(track.id);
        const selecting = state.selectionContext === listContext;

        const card = document.createElement('div');
        card.className = `track-card ${isCurrent ? 'playing' : ''} ${selecting ? 'selectable' : ''}`;
        card.dataset.trackId = track.id;
        card.innerHTML = `
          ${selecting ? `<input class="track-select" type="checkbox" aria-label="Seleccionar ${escapeHtml(track.title)}" ${state.selectedTrackIds.has(track.id) ? 'checked' : ''} />` : ''}
          <div class="track-thumb">
            ${track.type === 'video'
              ? '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3"/></svg>'
              : '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg>'
            }
          </div>
          <div class="track-info">
            <div class="track-title">${escapeHtml(track.title)}</div>
            <div class="track-meta">
              <span>${escapeHtml(track.artist)}</span>
              <span>•</span>
            <span>${escapeHtml(track.album && track.album !== 'Álbum desconocido' ? track.album : (track.folder || track.ext))}</span>
              ${track.duration ? `<span>• ${formatTime(track.duration)}</span>` : ''}
            </div>
          </div>
          <div class="track-actions">
            ${track.type === 'audio' ? `
              <button class="mini-action-btn ${isFav ? 'fav-active' : ''}" data-action="fav" title="Favorito">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2.2">
                  <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
                </svg>
              </button>
              <button class="mini-action-btn" data-action="addlist" title="Agregar a lista">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                  <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
                </svg>
              </button>
            ` : ''}
            ${playlistContextId && playlistContextId !== 'favorites' ? `
              <button class="mini-action-btn" data-action="remove-from-pl" title="Quitar de la lista" style="color:#FB7185;">✕</button>
            ` : ''}
            <button class="mini-action-btn" data-action="hide" title="Ocultar pista" aria-label="Ocultar ${escapeHtml(track.title)}">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 3l18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c5.5 0 9 7 9 7a16 16 0 0 1-2.2 3.1M6.2 6.2C3.9 7.8 3 12 3 12s3.5 7 9 7a10 10 0 0 0 4-.8"/></svg>
            </button>
            <button class="mini-action-btn delete-track-btn" data-action="delete-track" title="Eliminar archivo" aria-label="Eliminar ${escapeHtml(track.title)}">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/>
              </svg>
            </button>
          </div>
        `;

        if (track.type === 'audio' && track.artworkUrl) {
          const thumb = card.querySelector('.track-thumb');
          thumb.querySelector('svg')?.remove();
          const image = document.createElement('img');
          image.src = track.artworkUrl;
          image.alt = '';
          thumb.appendChild(image);
        }

        card.querySelector('.track-select')?.addEventListener('change', event => {
          if (event.target.checked) state.selectedTrackIds.add(track.id);
          else state.selectedTrackIds.delete(track.id);
          updateListTools();
        });

        card.addEventListener('click', (e) => {
          if (selecting && !e.target.closest('[data-action]')) {
            const checkbox = card.querySelector('.track-select');
            if (checkbox && e.target !== checkbox) checkbox.click();
            return;
          }
          const actionBtn = e.target.closest('[data-action]');
          if (actionBtn) {
            e.stopPropagation();
            const act = actionBtn.dataset.action;
            if (act === 'fav') toggleFavorite(track.id);
            else if (act === 'addlist') openPlaylistModal(track.id);
            else if (act === 'remove-from-pl') removeTrackFromPlaylist(playlistContextId, track.id);
            else if (act === 'hide') {
              state.hiddenTrackIds.add(track.id);
              saveJSON(STORAGE_KEYS.HIDDEN, [...state.hiddenTrackIds]);
              renderAllLists(); renderHiddenTracks(); showToast('Pista ocultada de la biblioteca');
            }
            else if (act === 'delete-track') deleteTrack(track.id);
            return;
          }
          playTrack(track.id, queueIds);
        });

        return card;
      }

      function escapeHtml(str) {
        return String(str).replace(/[&<>"']/g, s => ({
          '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[s]));
      }

      function renderMusicList() {
        const container = document.getElementById('musicList');
        const q = document.getElementById('searchMusic').value.trim().toLowerCase();
        const audioTracks = state.tracks.filter(t => t.type === 'audio' && !state.hiddenTrackIds.has(t.id));
        const filtered = audioTracks.filter(t =>
          t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q)
            || (t.album || '').toLowerCase().includes(q) || (t.folder || '').toLowerCase().includes(q)
            || t.name.toLowerCase().includes(q)
        );
        document.getElementById('musicCount').textContent = filtered.length;
        container.innerHTML = '';

        if (filtered.length === 0) {
          container.innerHTML = `
            <div class="empty-state">
              <div class="empty-state-icon">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>
                </svg>
              </div>
              <h3>${audioTracks.length ? 'Sin coincidencias' : 'Tu biblioteca está vacía'}</h3>
              <p>${audioTracks.length ? 'Prueba con otro nombre o artista.' : 'Toca "Cargar Música / Videos" para seleccionar archivos .mp3, .m4a, .wav u .ogg de tu celular.'}</p>
            </div>`;
          return;
        }

        const collator = new Intl.Collator('es', { sensitivity: 'base' });
        const sortTracks = tracks => {
          if (state.musicSort === 'library') return tracks;
          const key = state.musicSort === 'artist' ? 'artist' : 'title';
          return tracks.sort((a, b) => collator.compare(a[key] || '', b[key] || '') || collator.compare(a.title, b.title));
        };
        if (state.musicFilter === 'all') {
          sortTracks(filtered);
          const queueIds = filtered.map(track => track.id);
          filtered.forEach(track => container.appendChild(createTrackCard(track, queueIds, null, 'music')));
          return;
        }

        const groupKey = state.musicFilter === 'folder' ? 'folder'
          : (state.musicFilter === 'artist' ? 'artist' : 'album');
        const fallbackLabel = state.musicFilter === 'folder' ? 'Archivos seleccionados'
          : (state.musicFilter === 'artist' ? 'Artista desconocido' : 'Álbum desconocido');
        const groups = new Map();
        filtered.forEach(track => {
          const label = String(track[groupKey] || fallbackLabel).trim() || fallbackLabel;
          if (!groups.has(label)) groups.set(label, []);
          groups.get(label).push(track);
        });
        [...groups.entries()].sort((a, b) => collator.compare(a[0], b[0])).forEach(([label, tracks]) => {
          sortTracks(tracks);
          const section = document.createElement('section');
          section.className = 'music-group';
          const heading = document.createElement('div');
          heading.className = 'music-group-heading';
          const labelText = document.createElement('span');
          labelText.textContent = label;
          const count = document.createElement('span');
          count.className = 'music-group-count';
          count.textContent = `${tracks.length} ${tracks.length === 1 ? 'canción' : 'canciones'}`;
          heading.append(labelText, count);
          section.appendChild(heading);
          const queueIds = tracks.map(track => track.id);
          tracks.forEach(track => section.appendChild(createTrackCard(track, queueIds, null, 'music')));
          container.appendChild(section);
        });
      }

      function renderVideoList() {
        const container = document.getElementById('videoList');
        const q = document.getElementById('searchVideos').value.trim().toLowerCase();
        const videoTracks = state.tracks.filter(t => t.type === 'video' && !state.hiddenTrackIds.has(t.id));
        const filtered = videoTracks.filter(t =>
          t.title.toLowerCase().includes(q) || t.name.toLowerCase().includes(q)
        );
        document.getElementById('videoCount').textContent = filtered.length;
        container.innerHTML = '';

        if (filtered.length === 0) {
          container.innerHTML = `
            <div class="empty-state">
              <div class="empty-state-icon">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <rect x="2" y="4" width="20" height="16" rx="3"/><polygon points="10 9 16 12 10 15 10 9" fill="currentColor" stroke="none"/>
                </svg>
              </div>
              <h3>${videoTracks.length ? 'Sin videos encontrados' : 'No hay videos cargados'}</h3>
              <p>${videoTracks.length ? 'Prueba otro término de búsqueda.' : 'Carga archivos .mp4 desde tu teléfono para verlos con velocidad variable y bloqueo táctil.'}</p>
            </div>`;
          return;
        }

        const queueIds = filtered.map(t => t.id);
        filtered.forEach(t => container.appendChild(createTrackCard(t, queueIds, null, 'videos')));
      }

      function renderAllLists() {
        renderMusicList();
        renderVideoList();
        renderPlaylistPills();
        renderActivePlaylist();
        updateListTools();
      }

      function tracksForListContext(context) {
        if (context === 'music') return state.tracks.filter(track => track.type === 'audio');
        if (context === 'videos') return state.tracks.filter(track => track.type === 'video');
        if (!context.startsWith('playlist:')) return [];
        const id = context.slice('playlist:'.length);
        const ids = id === 'favorites'
          ? [...state.favorites]
          : (state.playlists.find(playlist => playlist.id === id)?.trackIds || []);
        const tracksById = new Map(state.tracks.map(track => [track.id, track]));
        return ids.map(trackId => tracksById.get(trackId)).filter(Boolean);
      }

      function updateListTools() {
        document.querySelectorAll('.list-tools').forEach(tools => {
          const context = tools.dataset.listContext;
          const selecting = state.selectionContext === context;
          const selectButton = tools.querySelector('[data-list-select]');
          const deleteButton = tools.querySelector('[data-list-delete]');
          if (selectButton) {
            selectButton.textContent = selecting ? 'Cancelar' : 'Seleccionar';
            selectButton.setAttribute('aria-pressed', String(selecting));
          }
          if (deleteButton) {
            deleteButton.textContent = `Eliminar (${state.selectedTrackIds.size})`;
            deleteButton.disabled = !selecting || state.selectedTrackIds.size === 0;
          }
        });
      }

      document.querySelectorAll('[data-list-select]').forEach(button => {
        button.addEventListener('click', () => {
          const context = button.closest('.list-tools').dataset.listContext;
          if (state.selectionContext === context) {
            state.selectionContext = null;
            state.selectedTrackIds.clear();
          } else {
            state.selectionContext = context;
            state.selectedTrackIds.clear();
          }
          renderAllLists();
        });
      });

      document.querySelectorAll('[data-list-delete]').forEach(button => {
        button.addEventListener('click', () => {
          if (!state.selectedTrackIds.size) return;
          deleteTracks([...state.selectedTrackIds]);
        });
      });

      document.querySelectorAll('[data-list-clear]').forEach(button => {
        button.addEventListener('click', () => clearList(button.closest('.list-tools').dataset.listContext));
      });

      function clearList(context) {
        const tracks = tracksForListContext(context);
        if (!tracks.length) return showToast('La lista ya está vacía');
        if (context === 'music' || context === 'videos') {
          const category = context === 'music' ? 'canciones' : 'videos';
          if (window.confirm(`¿Eliminar ${tracks.length} ${category} de LarkLite? Los archivos importados se quitarán de la aplicación; los descargados de Download se borrarán del teléfono.`)) {
            deleteTracks(tracks.map(track => track.id), true);
          }
          return;
        }

        const listName = context === 'playlist:favorites'
          ? 'Favoritos'
          : (state.playlists.find(playlist => `playlist:${playlist.id}` === context)?.name || 'esta lista');
        if (!window.confirm(`¿Vaciar ${listName}? Los archivos permanecerán en tu biblioteca.`)) return;
        if (context === 'playlist:favorites') {
          state.favorites.clear();
          saveJSON(STORAGE_KEYS.FAVORITES, []);
        } else {
          const playlist = state.playlists.find(item => `playlist:${item.id}` === context);
          if (playlist) playlist.trackIds = [];
          saveJSON(STORAGE_KEYS.PLAYLISTS, state.playlists);
        }
        state.selectionContext = null;
        state.selectedTrackIds.clear();
        renderAllLists();
        showToast('Lista vaciada');
      }

      function deleteTrack(trackId) {
        const track = state.tracks.find(item => item.id === trackId);
        if (!track) return;
        const prompt = track.deviceFile
          ? `¿Eliminar “${track.name}” permanentemente del teléfono?`
          : `¿Quitar “${track.name}” de LarkLite? El archivo original permanecerá en su ubicación.`;
        if (window.confirm(prompt)) deleteTracks([trackId], true);
      }

      async function deleteTracks(trackIds, confirmed = false) {
        const ids = new Set(trackIds);
        const tracks = state.tracks.filter(track => ids.has(track.id));
        if (!tracks.length) return;
        if (!confirmed && !window.confirm(`¿Eliminar ${tracks.length} archivo(s) seleccionado(s)? Los archivos de Download se borrarán del teléfono.`)) return;

        const currentWasSelected = ids.has(state.currentTrackId);
        const oldQueue = [...state.currentQueue];
        const oldIndex = oldQueue.indexOf(state.currentTrackId);
        const nextCandidateId = currentWasSelected
          ? [...oldQueue.slice(oldIndex + 1), ...oldQueue.slice(0, oldIndex), ...state.tracks.map(track => track.id)]
              .find(id => !ids.has(id) && state.tracks.some(track => track.id === id && track.type === state.tracks.find(item => item.id === state.currentTrackId)?.type))
          : null;

        if (currentWasSelected) {
          pauseCurrentMedia();
          if (nativePlaybackActive) await nativePlayback?.stop().catch(() => {});
          closeVideoPlayer(false);
        }

        const removed = [];
        const errors = [];
        for (const track of tracks) {
          try {
            if (track.deviceFile) {
              if (!mediaLibrary?.deleteDownload) throw new Error('Android no ofrece la función para eliminar este archivo.');
              await mediaLibrary.deleteDownload({ uri: track.nativeUri });
            } else {
              await removeFileFromDB(track.id);
            }
            removed.push(track);
          } catch (error) {
            errors.push({ track, error });
          }
        }

        const removedIds = new Set(removed.map(track => track.id));
        for (const track of removed) {
          if (track.url?.startsWith('blob:')) URL.revokeObjectURL(track.url);
          if (track.artworkUrl) URL.revokeObjectURL(track.artworkUrl);
          state.tracks = state.tracks.filter(item => item.id !== track.id);
          loadedTrackIds.delete(track.id);
          state.favorites.delete(track.id);
          state.hiddenTrackIds.delete(track.id);
          state.playlists.forEach(playlist => {
            playlist.trackIds = playlist.trackIds.filter(id => id !== track.id);
          });
        }
        saveJSON(STORAGE_KEYS.FAVORITES, [...state.favorites]);
        saveJSON(STORAGE_KEYS.HIDDEN, [...state.hiddenTrackIds]);
        saveJSON(STORAGE_KEYS.PLAYLISTS, state.playlists);
        state.currentQueue = state.currentQueue.filter(id => !removedIds.has(id));
        state.selectedTrackIds.clear();
        state.selectionContext = null;

        if (currentWasSelected && removedIds.has(state.currentTrackId)) {
          if (nextCandidateId && state.tracks.some(track => track.id === nextCandidateId)) {
            const nextQueue = state.currentQueue.length ? state.currentQueue : state.tracks.map(track => track.id);
            playTrack(nextCandidateId, nextQueue);
          } else {
            clearCurrentTrack();
          }
        } else if (currentWasSelected) {
          const stillAvailable = state.tracks.find(track => track.id === state.currentTrackId);
          if (stillAvailable) playTrack(stillAvailable.id, state.currentQueue);
        } else if (nativePlaybackActive && removedIds.size) {
          await nativePlayback?.removeTracks({ ids: [...removedIds] }).catch(() => {});
        }

        renderAllLists();
        updateFullPlayerFavIcon();
        if (errors.length) {
          showToast(`${removed.length} eliminado(s); no se pudieron borrar ${errors.length} archivo(s)`);
          console.warn('No se pudieron eliminar algunos archivos:', errors);
        } else {
          showToast(`${removed.length} archivo(s) eliminado(s)`);
        }
      }

      function clearCurrentTrack() {
        const previousTrack = state.tracks.find(track => track.id === state.currentTrackId);
        if (previousTrack?.artworkUrl) URL.revokeObjectURL(previousTrack.artworkUrl);
        if (previousTrack) {
          previousTrack.artworkUrl = null;
          previousTrack.artworkData = null;
          previousTrack.artworkLoaded = false;
        }
        nativePlaybackActive = false;
        nativePlaybackDuration = 0;
        audioEl.pause();
        audioEl.removeAttribute('src');
        audioEl.load();
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.load();
        state.currentTrackId = null;
        state.currentQueue = [];
        state.isPlaying = false;
        miniPlayer.classList.remove('visible');
        const miniArtwork = document.getElementById('miniArtwork');
        const fullArtwork = document.getElementById('fpArtwork');
        miniArtwork.removeAttribute('src');
        miniArtwork.hidden = true;
        document.querySelector('.mini-art').classList.remove('has-artwork');
        fullArtwork.removeAttribute('src');
        fullArtwork.hidden = true;
        document.getElementById('fpDisc').classList.remove('has-artwork');
        fullPlayer.classList.remove('open');
        fullPlayer.setAttribute('aria-hidden', 'true');
        syncPlayIcons(false);
        if ('mediaSession' in navigator) {
          navigator.mediaSession.metadata = null;
          navigator.mediaSession.playbackState = 'none';
          try { navigator.mediaSession.setPositionState(); } catch {}
        }
      }

      /* ================= FAVORITES & CUSTOM PLAYLISTS ================= */
      function toggleFavorite(trackId) {
        if (state.favorites.has(trackId)) {
          state.favorites.delete(trackId);
          showToast('Quitado de Favoritos');
        } else {
          state.favorites.add(trackId);
          showToast('Añadido a Favoritos ♥');
        }
        saveJSON(STORAGE_KEYS.FAVORITES, [...state.favorites]);
        updateFullPlayerFavIcon();
        renderAllLists();
      }

      document.getElementById('createPlaylistBtn').addEventListener('click', () => {
        const input = document.getElementById('newPlaylistName');
        const name = input.value.trim();
        if (!name) return showToast('Escribe un nombre para la lista');
        const pl = { id: 'pl_' + Date.now(), name, trackIds: [] };
        state.playlists.push(pl);
        saveJSON(STORAGE_KEYS.PLAYLISTS, state.playlists);
        state.activePlaylistView = pl.id;
        input.value = '';
        renderAllLists();
        showToast(`Lista "${name}" creada`);
      });

      document.getElementById('deletePlaylistBtn').addEventListener('click', () => {
        if (state.activePlaylistView === 'favorites') return;
        state.playlists = state.playlists.filter(p => p.id !== state.activePlaylistView);
        saveJSON(STORAGE_KEYS.PLAYLISTS, state.playlists);
        state.activePlaylistView = 'favorites';
        renderAllLists();
        showToast('Lista eliminada');
      });

      function removeTrackFromPlaylist(plId, trackId) {
        const pl = state.playlists.find(p => p.id === plId);
        if (!pl) return;
        pl.trackIds = pl.trackIds.filter(id => id !== trackId);
        saveJSON(STORAGE_KEYS.PLAYLISTS, state.playlists);
        renderActivePlaylist();
        showToast('Canción quitada de la lista');
      }

      function renderPlaylistPills() {
        const pillsEl = document.getElementById('playlistPills');
        pillsEl.innerHTML = '';

        const favBtn = document.createElement('button');
        favBtn.className = `pill-btn ${state.activePlaylistView === 'favorites' ? 'active' : ''}`;
        favBtn.innerHTML = `♥ Favoritos (${state.favorites.size})`;
        favBtn.addEventListener('click', () => {
          state.selectionContext = null;
          state.selectedTrackIds.clear();
          state.activePlaylistView = 'favorites';
          renderPlaylistPills();
          renderActivePlaylist();
        });
        pillsEl.appendChild(favBtn);

        state.playlists.forEach(pl => {
          const btn = document.createElement('button');
          btn.className = `pill-btn ${state.activePlaylistView === pl.id ? 'active' : ''}`;
          btn.textContent = `${pl.name} (${pl.trackIds.length})`;
          btn.addEventListener('click', () => {
            state.selectionContext = null;
            state.selectedTrackIds.clear();
            state.activePlaylistView = pl.id;
            renderPlaylistPills();
            renderActivePlaylist();
          });
          pillsEl.appendChild(btn);
        });
      }

      function renderActivePlaylist() {
        const listEl = document.getElementById('playlistTracksList');
        const titleEl = document.getElementById('activePlaylistTitle');
        const delBtn = document.getElementById('deletePlaylistBtn');
        document.querySelector('#playlistListHeader .list-tools').dataset.listContext = `playlist:${state.activePlaylistView}`;
        const q = document.getElementById('searchPlaylists').value.trim().toLowerCase();

        let targetIds = [];
        if (state.activePlaylistView === 'favorites') {
          titleEl.textContent = 'Favoritos';
          delBtn.style.display = 'none';
          targetIds = [...state.favorites];
        } else {
          const pl = state.playlists.find(p => p.id === state.activePlaylistView);
          if (!pl) {
            state.activePlaylistView = 'favorites';
            return renderActivePlaylist();
          }
          titleEl.textContent = pl.name;
          delBtn.style.display = 'flex';
          targetIds = pl.trackIds;
        }

        const resolved = targetIds
          .map(id => state.tracks.find(t => t.id === id))
          .filter(Boolean)
          .filter(t => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q));

        listEl.innerHTML = '';
        if (resolved.length === 0) {
          listEl.innerHTML = `
            <div class="empty-state" style="padding:24px 16px;">
              <p>${targetIds.length === 0 ? 'Esta lista aún no tiene canciones cargadas.' : 'Sin resultados para tu búsqueda.'}</p>
            </div>`;
          return;
        }

        const queueIds = resolved.map(t => t.id);
        resolved.forEach(t => listEl.appendChild(createTrackCard(t, queueIds, state.activePlaylistView, `playlist:${state.activePlaylistView}`)));
        updateListTools();
      }

      /* Playlist Modal */
      const playlistModal = document.getElementById('playlistModal');
      const modalPlaylistChoices = document.getElementById('modalPlaylistChoices');

      function openPlaylistModal(trackId) {
        state.modalTargetTrackId = trackId;
        modalPlaylistChoices.innerHTML = '';
        if (state.playlists.length === 0) {
          modalPlaylistChoices.innerHTML = '<p style="color:var(--text-secondary);font-size:0.88rem;padding:12px 0;">Primero crea una lista en la pestaña <strong>Listas</strong>.</p>';
        } else {
          state.playlists.forEach(pl => {
            const exists = pl.trackIds.includes(trackId);
            const item = document.createElement('div');
            item.className = 'track-card';
            item.innerHTML = `
              <div class="track-info">
                <div class="track-title">${escapeHtml(pl.name)}</div>
                <div class="track-meta">${pl.trackIds.length} canciones</div>
              </div>
              <span style="color:var(--accent-color);font-weight:700;font-size:0.82rem;">${exists ? 'Agregada ✓' : '+ Agregar'}</span>
            `;
            item.addEventListener('click', () => {
              if (!exists) {
                pl.trackIds.push(trackId);
                saveJSON(STORAGE_KEYS.PLAYLISTS, state.playlists);
                renderAllLists();
                showToast(`Agregada a "${pl.name}"`);
              }
              playlistModal.classList.remove('open');
            });
            modalPlaylistChoices.appendChild(item);
          });
        }
        playlistModal.classList.add('open');
      }

      document.getElementById('closePlaylistModal').addEventListener('click', () => playlistModal.classList.remove('open'));
      playlistModal.addEventListener('click', (e) => {
        if (e.target === playlistModal) playlistModal.classList.remove('open');
      });

      /* ================= DIRECT URL DOWNLOADER ================= */
      const directUrlInput = document.getElementById('directUrlInput');
      const downloadUrlBtn = document.getElementById('downloadUrlBtn');
      const downloadStatus = document.getElementById('downloadStatus');

      downloadUrlBtn.addEventListener('click', async () => {
        const url = directUrlInput.value.trim();
        if (!url) {
          downloadStatus.className = 'download-status error';
          downloadStatus.textContent = 'Ingresa una URL válida terminada en .mp3 o .mp4.';
          return;
        }

        downloadUrlBtn.disabled = true;
        downloadStatus.className = 'download-status';
        downloadStatus.textContent = 'Descargando archivo...';

        try {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const blob = await res.blob();
          const urlPath = url.split('?')[0].split('#')[0];
          let filename = urlPath.substring(urlPath.lastIndexOf('/') + 1) || 'descarga-larklite.mp3';
          if (!/\.(mp3|m4a|wav|ogg|mp4)$/i.test(filename)) {
            filename += blob.type.includes('video') ? '.mp4' : '.mp3';
          }

          // Trigger save to phone storage
          const blobUrl = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = blobUrl;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);

          // Also add directly to local library
          await addMediaFile(blob, filename, blob.type, blob.size, true);
          renderAllLists();

          downloadStatus.className = 'download-status success';
          downloadStatus.textContent = `¡Descargado y añadido: ${filename}!`;
          directUrlInput.value = '';
          showToast('Descarga completada');
        } catch (err) {
          downloadStatus.className = 'download-status error';
          downloadStatus.textContent = 'No se pudo descargar (verifica el enlace o permisos CORS del servidor).';
        } finally {
          downloadUrlBtn.disabled = false;
        }
      });

      /* ================= AUDIO & VIDEO PLAYBACK ENGINE ================= */
      const miniPlayer = document.getElementById('miniPlayer');
      const fullPlayer = document.getElementById('fullPlayer');
      const videoOverlay = document.getElementById('videoOverlay');
      let playRequestSequence = 0;

      async function playTrack(trackId, queueIds = null) {
        const requestSequence = ++playRequestSequence;
        const track = state.tracks.find(t => t.id === trackId);
        if (!track) return;

        if (track.type === 'audio') await ensureTrackMetadata(track, true);
        if (requestSequence !== playRequestSequence) return;
        if (!state.tracks.some(item => item.id === trackId)) return;
        const previousTrack = state.tracks.find(item => item.id === state.currentTrackId);
        if (previousTrack && previousTrack.id !== track.id) releaseTrackArtwork(previousTrack);

        if (queueIds && queueIds.length) {
          state.currentQueue = [...queueIds];
        } else if (!state.currentQueue.includes(trackId)) {
          state.currentQueue = state.tracks.filter(t => t.type === track.type).map(t => t.id);
        }

        state.currentTrackId = track.id;

        if (track.type === 'video') {
          initWebAudio(videoEl);
          if (nativePlaybackActive) nativePlayback?.stop().catch(() => {});
          nativePlaybackActive = false;
          audioEl.pause();
          openVideoPlayer(track);
        } else {
          closeVideoPlayer(false);
          if (track.deviceFile && nativePlayback && window.Capacitor?.isNativePlatform?.()) {
            audioEl.pause();
            const tracksById = new Map(state.tracks.map(item => [item.id, item]));
            const nativeQueue = state.currentQueue
              .map(id => tracksById.get(id))
              .filter(item => item?.type === 'audio' && item.deviceFile && item.nativeUri);
            if (!nativeQueue.some(item => item.id === track.id)) nativeQueue.unshift(track);
            const nativeStartIndex = Math.max(0, nativeQueue.findIndex(item => item.id === track.id));
            nativePlaybackActive = true;
            nativePlayback.playQueue({
              tracks: nativeQueue.map(item => ({
                id: item.id,
                uri: item.nativeUri,
                title: item.title,
                artist: item.artist,
                album: item.album,
                artwork: item.artworkData || ''
              })),
              startIndex: nativeStartIndex
            }).then(() => {
              syncNativeModes();
              nativePlayback?.setPlaybackSpeed?.({ speed: [1, 1.25, 1.5][state.audioSpeedIndex] || 1 })?.catch(() => {});
              updateMediaSession(track);
            }).catch(error => {
              nativePlaybackActive = false;
              console.warn('No se pudo iniciar el reproductor de Android:', error);
              showToast('No se pudo iniciar esta canción');
            });
          } else {
            if (nativePlaybackActive) nativePlayback?.stop().catch(() => {});
            nativePlaybackActive = false;
            if (isEqActive()) initWebAudio();
            audioEl.src = track.url;
            audioEl.playbackRate = [1, 1.25, 1.5][state.audioSpeedIndex] || 1;
            audioEl.play().catch(() => {});
          }
          updateMiniAndFullUI(track);
          miniPlayer.classList.add('visible');
          if (!nativePlaybackActive) updateMediaSession(track);
        }
        renderAllLists();
      }

      function pauseCurrentMedia() {
        if (nativePlaybackActive) nativePlayback?.pause().catch(() => {});
        if (audioCtx && isEqActive()) audioCtx.suspend().catch(() => {});
        if (!audioEl.paused) audioEl.pause();
        if (!videoEl.paused) videoEl.pause();
      }

      function togglePlayPause() {
        const track = state.tracks.find(t => t.id === state.currentTrackId);
        if (!track) return;
        if (isEqActive() && track.type === 'audio') initWebAudio();
        if (track.type === 'video') {
          if (videoEl.paused) videoEl.play();
          else videoEl.pause();
        } else {
          if (nativePlaybackActive) (state.isPlaying ? nativePlayback?.pause() : nativePlayback?.play())?.catch(() => {});
          else if (audioEl.paused) audioEl.play();
          else audioEl.pause();
        }
      }

      function playNext(auto = false) {
        if (!state.currentQueue.length) return;
        if (auto && !state.autoplay) return;
        if (nativePlaybackActive) {
          if (auto && state.repeat === 'one') nativePlayback?.seekTo({ seconds: 0 }).then(() => nativePlayback.play()).catch(() => {});
          else nativePlayback?.next().catch(() => {});
          return;
        }
        if (auto && state.repeat === 'one') {
          audioEl.currentTime = 0;
          audioEl.play();
          return;
        }
        const idx = state.currentQueue.indexOf(state.currentTrackId);
        let nextIdx;
        if (state.shuffle && state.currentQueue.length > 1) {
          do {
            nextIdx = Math.floor(Math.random() * state.currentQueue.length);
          } while (nextIdx === idx);
        } else {
          nextIdx = idx + 1;
          if (nextIdx >= state.currentQueue.length) {
            if (state.repeat === 'all' || !auto) nextIdx = 0;
            else return;
          }
        }
        playTrack(state.currentQueue[nextIdx]);
      }

      function playPrev() {
        if (!state.currentQueue.length) return;
        if (nativePlaybackActive) {
          nativePlayback?.previous().catch(() => {});
          return;
        }
        if (audioEl.currentTime > 3) {
          audioEl.currentTime = 0;
          return;
        }
        const idx = state.currentQueue.indexOf(state.currentTrackId);
        const prevIdx = idx <= 0 ? state.currentQueue.length - 1 : idx - 1;
        playTrack(state.currentQueue[prevIdx]);
      }

      /* Audio Events */
      const PLAY_SVG = '<polygon points="6 3 20 12 6 21 6 3"/>';
      const PAUSE_SVG = '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>';

      function syncPlayIcons(isPlaying) {
        state.isPlaying = isPlaying;
        document.getElementById('miniPlayIcon').innerHTML = isPlaying ? PAUSE_SVG : PLAY_SVG;
        document.getElementById('fpPlayIcon').innerHTML = isPlaying ? PAUSE_SVG : PLAY_SVG;
        document.getElementById('fpDisc').classList.toggle('spinning', isPlaying);
        if ('mediaSession' in navigator) {
          navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
        }
      }

      audioEl.addEventListener('play', () => {
        syncPlayIcons(true);
        if (audioCtx && isEqActive() && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      });
      audioEl.addEventListener('pause', () => {
        syncPlayIcons(false);
        if (audioCtx && isEqActive()) audioCtx.suspend().catch(() => {});
      });
      audioEl.addEventListener('ended', () => playNext(true));
      audioEl.addEventListener('loadedmetadata', () => {
        const track = state.tracks.find(item => item.id === state.currentTrackId);
        if (track?.type === 'audio' && !nativePlaybackActive) {
          updateTrackDuration(track, audioEl.duration);
          updateMediaSessionPosition(audioEl.duration, audioEl.currentTime, audioEl.playbackRate);
        }
      });

      function syncNativeModes() {
        const repeatMode = state.repeat === 'one' ? 1 : (state.repeat === 'all' ? 2 : 0);
        nativePlayback?.setModes({ repeat: repeatMode, shuffle: state.shuffle }).catch(() => {});
      }

      if (nativePlayback && window.Capacitor?.isNativePlatform?.()) {
        nativePlayback.addListener('playbackState', playback => {
          if (!playback.hasMedia) {
            nativePlaybackActive = false;
            nativePlaybackDuration = 0;
            syncPlayIcons(false);
            return;
          }
          nativePlaybackActive = true;
          nativePlaybackDuration = playback.duration || 0;
          const track = state.tracks.find(item => item.id === playback.mediaId);
          if (track && state.currentTrackId !== track.id) {
            const previousTrack = state.tracks.find(item => item.id === state.currentTrackId);
            if (previousTrack) releaseTrackArtwork(previousTrack);
            state.currentTrackId = track.id;
            updateMiniAndFullUI(track);
            miniPlayer.classList.add('visible');
            updateMediaSession(track);
            renderAllLists();
            if (track.ext === 'MP3' && !track.artworkLoaded) {
              ensureTrackMetadata(track, true).then(() => {
                if (state.currentTrackId !== track.id) return;
                updateMiniAndFullUI(track);
                updateMediaSession(track);
              });
            }
          }
          if (track) {
            updateTrackDuration(track, nativePlaybackDuration);
            syncPlayIcons(playback.playing);
            updateMediaSessionPosition(nativePlaybackDuration, playback.position, 1);
            if (nativePlaybackDuration > 0 && !isSeekingAudio) {
              const pct = Math.min(100, playback.position / nativePlaybackDuration * 100);
              fpSeek.value = pct;
              document.getElementById('miniProgressFill').style.width = `${pct}%`;
              document.getElementById('fpCurrentTime').textContent = formatTime(playback.position);
              document.getElementById('fpDuration').textContent = formatTime(nativePlaybackDuration);
            }
          }
        });
        setInterval(() => {
          if (nativePlaybackActive && document.visibilityState === 'visible') {
            nativePlayback.getPlaybackState().catch(() => {});
          }
        }, 1500);
      }

      const fpSeek = document.getElementById('fpSeek');
      let isSeekingAudio = false;

      audioEl.addEventListener('timeupdate', () => {
        if (document.hidden || !audioEl.duration || isSeekingAudio) return;
        const pct = (audioEl.currentTime / audioEl.duration) * 100;
        fpSeek.value = pct;
        document.getElementById('miniProgressFill').style.width = `${pct}%`;
        document.getElementById('fpCurrentTime').textContent = formatTime(audioEl.currentTime);
        document.getElementById('fpDuration').textContent = formatTime(audioEl.duration);
      });

      fpSeek.addEventListener('input', () => {
        isSeekingAudio = true;
        if (audioEl.duration) {
          const target = (fpSeek.value / 100) * audioEl.duration;
          document.getElementById('fpCurrentTime').textContent = formatTime(target);
        }
      });

      fpSeek.addEventListener('change', () => {
        if (nativePlaybackActive && nativePlaybackDuration > 0) {
          nativePlayback?.seekTo({ seconds: (fpSeek.value / 100) * nativePlaybackDuration }).catch(() => {});
        } else if (audioEl.duration) {
          audioEl.currentTime = (fpSeek.value / 100) * audioEl.duration;
        }
        isSeekingAudio = false;
      });

      /* Mini & Full Player UI Bindings */
      function updateMiniAndFullUI(track) {
        document.getElementById('miniTitle').textContent = track.title;
        document.getElementById('miniArtist').textContent = track.artist;
        document.getElementById('fpTitle').textContent = track.title;
        document.getElementById('fpArtist').textContent = track.album && track.album !== 'Álbum desconocido'
          ? `${track.artist} · ${track.album}` : track.artist;
        const hasArtwork = Boolean(track.artworkUrl);
        const miniArtwork = document.getElementById('miniArtwork');
        const miniArt = document.querySelector('.mini-art');
        const fullArtwork = document.getElementById('fpArtwork');
        const fullDisc = document.getElementById('fpDisc');
        const ambient = document.getElementById('fpAmbient');
        ambient.style.backgroundImage = hasArtwork
          ? `url("${track.artworkUrl}")`
          : 'radial-gradient(circle at 50% 30%, rgba(var(--accent-rgb),.42), transparent 66%)';
        for (const [image, container] of [[miniArtwork, miniArt], [fullArtwork, fullDisc]]) {
          if (hasArtwork) {
            image.src = track.artworkUrl;
            image.hidden = false;
            container.classList.add('has-artwork');
          } else {
            image.removeAttribute('src');
            image.hidden = true;
            container.classList.remove('has-artwork');
          }
        }
        const titleEl = document.getElementById('fpTitle');
        requestAnimationFrame(() => {
          const overflow = Math.max(0, titleEl.scrollWidth - titleEl.clientWidth);
          titleEl.classList.toggle('marquee', overflow > 24);
          titleEl.style.setProperty('--title-overflow', `${-overflow}px`);
        });
        updateFullPlayerFavIcon();
      }

      function releaseTrackArtwork(track) {
        if (!track) return;
        if (track.artworkUrl) URL.revokeObjectURL(track.artworkUrl);
        track.artworkUrl = null;
        track.artworkData = null;
        track.artworkLoaded = false;
      }

      function updateFullPlayerFavIcon() {
        const btn = document.getElementById('fpFavBtn');
        const isFav = state.favorites.has(state.currentTrackId);
        btn.style.color = isFav ? '#F43F5E' : 'var(--text-primary)';
        btn.querySelector('path').setAttribute('fill', isFav ? 'currentColor' : 'none');
      }

      miniPlayer.addEventListener('click', (e) => {
        if (e.target.closest('#miniPlayBtn')) return;
        fullPlayer.classList.add('open');
        fullPlayer.setAttribute('aria-hidden', 'false');
      });

      document.getElementById('miniPlayBtn').addEventListener('click', (e) => {
        e.stopPropagation();
        togglePlayPause();
      });

      document.getElementById('closeFullPlayerBtn').addEventListener('click', () => {
        fullPlayer.classList.remove('open');
        fullPlayer.setAttribute('aria-hidden', 'true');
      });

      document.getElementById('fpPlayBtn').addEventListener('click', togglePlayPause);
      document.getElementById('nextBtn').addEventListener('click', () => playNext(false));
      document.getElementById('prevBtn').addEventListener('click', playPrev);
      document.getElementById('fpFavBtn').addEventListener('click', () => {
        if (state.currentTrackId) toggleFavorite(state.currentTrackId);
      });
      document.getElementById('fpAddPlaylistBtn').addEventListener('click', () => {
        if (state.currentTrackId) openPlaylistModal(state.currentTrackId);
      });
      const queueModal = document.getElementById('queueModal');
      function openQueue() {
        const list = document.getElementById('queueTracksList');
        list.innerHTML = '';
        const tracks = state.currentQueue.map(id => state.tracks.find(track => track.id === id)).filter(Boolean);
        if (!tracks.length) list.innerHTML = '<div class="empty-state"><p>No hay pistas en la cola.</p></div>';
        else tracks.forEach(track => {
          const row = document.createElement('button'); row.type = 'button';
          row.className = `queue-track-row ${track.id === state.currentTrackId ? 'active' : ''}`;
          row.innerHTML = `<span>${track.id === state.currentTrackId ? '♫' : '♪'}</span><span><b>${escapeHtml(track.title)}</b><small>${escapeHtml(track.artist)}</small></span>`;
          row.addEventListener('click', () => { playTrack(track.id, state.currentQueue); queueModal.classList.remove('open'); });
          list.appendChild(row);
        });
        queueModal.classList.add('open'); queueModal.setAttribute('aria-hidden', 'false');
      }
      document.getElementById('fpQueueBtn').addEventListener('click', openQueue);
      const closeQueue = () => { queueModal.classList.remove('open'); queueModal.setAttribute('aria-hidden', 'true'); };
      document.getElementById('closeQueueModal').addEventListener('click', closeQueue);
      queueModal.addEventListener('click', event => { if (event.target === queueModal) closeQueue(); });
      document.getElementById('fpTimerBtn').addEventListener('click', () => openSettings('playbackSettings'));
      document.getElementById('fpSpeedBtn').addEventListener('click', event => {
        const speeds = [1, 1.25, 1.5];
        state.audioSpeedIndex = (state.audioSpeedIndex + 1) % speeds.length;
        const speed = speeds[state.audioSpeedIndex];
        audioEl.playbackRate = speed;
        if (nativePlaybackActive) nativePlayback?.setPlaybackSpeed?.({ speed })?.catch(() => {});
        event.currentTarget.textContent = `${Number.isInteger(speed) ? speed.toFixed(1) : speed}×`;
      });
      document.getElementById('fpOpenEqBtn').addEventListener('click', () => {
        fullPlayer.classList.remove('open');
        switchTab('eq');
      });

      let playerSwipeStartY = null;
      document.querySelector('.fp-header').addEventListener('pointerdown', event => { playerSwipeStartY = event.clientY; });
      document.querySelector('.fp-header').addEventListener('pointerup', event => {
        if (playerSwipeStartY !== null && event.clientY - playerSwipeStartY > 64) {
          fullPlayer.classList.remove('open'); fullPlayer.setAttribute('aria-hidden', 'true');
        }
        playerSwipeStartY = null;
      });

      document.getElementById('shuffleBtn').addEventListener('click', (e) => {
        state.shuffle = !state.shuffle;
        syncNativeModes();
        e.currentTarget.classList.toggle('active', state.shuffle);
        showToast(state.shuffle ? 'Modo aleatorio activado' : 'Modo aleatorio desactivado');
      });

      document.getElementById('shuffleAllBtn').addEventListener('click', () => {
        const audioIds = state.tracks.filter(t => t.type === 'audio').map(t => t.id);
        if (!audioIds.length) return showToast('Carga canciones primero');
        state.shuffle = true;
        syncNativeModes();
        document.getElementById('shuffleBtn').classList.add('active');
        const randId = audioIds[Math.floor(Math.random() * audioIds.length)];
        playTrack(randId, audioIds);
      });

      document.getElementById('repeatBtn').addEventListener('click', (e) => {
        const modes = ['none', 'all', 'one'];
        const next = modes[(modes.indexOf(state.repeat) + 1) % modes.length];
        state.repeat = next;
        syncNativeModes();
        const badge = document.getElementById('repeatBadge');
        e.currentTarget.classList.toggle('active', next !== 'none');
        badge.style.display = next === 'one' ? 'inline-block' : 'none';
        const labels = { none: 'Repetir: Desactivado', all: 'Repetir: Todas', one: 'Repetir: Una canción' };
        showToast(labels[next]);
      });

      /* ================= MEDIA SESSION API (ANDROID LOCK SCREEN) ================= */
      const mediaArtworkCache = new Map();

      function createMediaArtwork(track) {
        const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent-color').trim() || '#FACC15';
        const cacheKey = `${track.id}:${accent}`;
        if (mediaArtworkCache.has(cacheKey)) return mediaArtworkCache.get(cacheKey);
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = 512;
        const context = canvas.getContext('2d');
        context.fillStyle = '#0B0E14';
        context.fillRect(0, 0, 512, 512);
        context.fillStyle = accent;
        context.beginPath();
        context.arc(256, 256, 190, 0, Math.PI * 2);
        context.fill();
        context.fillStyle = '#0B0E14';
        context.font = 'bold 250px Arial, sans-serif';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillText('♪', 256, 270);
        const artwork = canvas.toDataURL('image/png');
        mediaArtworkCache.set(cacheKey, artwork);
        if (mediaArtworkCache.size > 12) mediaArtworkCache.delete(mediaArtworkCache.keys().next().value);
        return artwork;
      }

      function updateMediaSession(track) {
        if (!track || !('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
        const artwork = track.artworkData || createMediaArtwork(track);
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artist || 'LarkLite',
          album: track.album || 'LarkLite Reproductor',
          artwork: [{ src: artwork, sizes: '512x512', type: 'image/png' }]
        });

        const handlers = {
          play: () => nativePlaybackActive ? nativePlayback?.play() : audioEl.play(),
          pause: () => nativePlaybackActive ? nativePlayback?.pause() : audioEl.pause(),
          previoustrack: playPrev,
          nexttrack: () => playNext(false),
          seekto: details => {
            if (details.seekTime === undefined) return;
            if (nativePlaybackActive) nativePlayback?.seekTo({ seconds: details.seekTime });
            else audioEl.currentTime = details.seekTime;
          }
        };
        Object.entries(handlers).forEach(([action, handler]) => {
          try { navigator.mediaSession.setActionHandler(action, handler); } catch {}
        });
        if (nativePlaybackActive) {
          nativePlayback?.updateMetadata({
            id: track.id,
            title: track.title,
            artist: track.artist || 'LarkLite',
            album: track.album || 'LarkLite Reproductor',
            artwork
          })?.catch(error => console.warn('No se pudo enviar la carátula a Android:', error));
        }
        updateMediaSessionPosition(
          nativePlaybackActive ? nativePlaybackDuration : audioEl.duration,
          nativePlaybackActive ? 0 : audioEl.currentTime,
          nativePlaybackActive ? 1 : audioEl.playbackRate
        );
      }

      function updateMediaSessionPosition(duration, position, playbackRate = 1) {
        if ('mediaSession' in navigator && 'setPositionState' in navigator.mediaSession && Number.isFinite(duration) && duration > 0) {
          try {
            navigator.mediaSession.setPositionState({
              duration,
              playbackRate,
              position: Math.max(0, Math.min(position || 0, duration))
            });
          } catch {}
        }
      }

      /* ================= INTEGRATED MP4 VIDEO PLAYER ================= */
      const videoHud = document.getElementById('videoHud');
      const videoSeek = document.getElementById('videoSeek');
      const videoUnlockBtn = document.getElementById('videoUnlockBtn');
      const videoSpeedBtn = document.getElementById('videoSpeedBtn');

      videoEl.addEventListener('loadedmetadata', () => {
        const track = state.tracks.find(item => item.id === state.currentTrackId);
        if (track?.type === 'video') updateTrackDuration(track, videoEl.duration);
      });

      function openVideoPlayer(track) {
        videoEl.src = track.url;
        videoEl.playbackRate = VIDEO_SPEEDS[state.videoSpeedIdx];
        document.getElementById('videoTitle').textContent = track.title;
        videoOverlay.classList.add('open');
        state.videoLocked = false;
        state.videoHudVisible = true;
        videoHud.classList.remove('hidden');
        videoUnlockBtn.classList.remove('visible');
        videoEl.play().catch(() => {});
      }

      function closeVideoPlayer(stopPlayback = true) {
        videoEl.pause();
        if (stopPlayback) {
          videoEl.removeAttribute('src');
          videoEl.load();
        }
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        videoOverlay.classList.remove('open');
      }

      document.getElementById('closeVideoBtn').addEventListener('click', () => closeVideoPlayer(true));

      videoEl.addEventListener('play', () => {
        document.getElementById('videoPlayIcon').innerHTML = PAUSE_SVG;
      });
      videoEl.addEventListener('pause', () => {
        document.getElementById('videoPlayIcon').innerHTML = PLAY_SVG;
      });
      videoEl.addEventListener('timeupdate', () => {
        if (document.hidden || !videoEl.duration) return;
        videoSeek.value = (videoEl.currentTime / videoEl.duration) * 100;
        document.getElementById('videoCurrentTime').textContent = formatTime(videoEl.currentTime);
        document.getElementById('videoDuration').textContent = formatTime(videoEl.duration);
      });

      videoSeek.addEventListener('input', () => {
        if (videoEl.duration) {
          videoEl.currentTime = (videoSeek.value / 100) * videoEl.duration;
        }
      });

      document.getElementById('videoPlayBtn').addEventListener('click', (e) => {
        e.stopPropagation();
        if (videoEl.paused) videoEl.play();
        else videoEl.pause();
      });

      document.getElementById('videoRewindBtn').addEventListener('click', (e) => {
        e.stopPropagation();
        videoEl.currentTime = Math.max(0, videoEl.currentTime - 10);
      });

      document.getElementById('videoForwardBtn').addEventListener('click', (e) => {
        e.stopPropagation();
        videoEl.currentTime = Math.min(videoEl.duration || 0, videoEl.currentTime + 10);
      });

      videoSpeedBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        state.videoSpeedIdx = (state.videoSpeedIdx + 1) % VIDEO_SPEEDS.length;
        const speed = VIDEO_SPEEDS[state.videoSpeedIdx];
        videoEl.playbackRate = speed;
        videoSpeedBtn.textContent = `${Number.isInteger(speed) ? speed.toFixed(1) : speed}x`;
      });

      document.getElementById('videoFullscreenBtn').addEventListener('click', (e) => {
        e.stopPropagation();
        if (!document.fullscreenElement) {
          videoOverlay.requestFullscreen?.().catch(() => showToast('Pantalla completa activada'));
        } else {
          document.exitFullscreen?.();
        }
      });

      document.getElementById('videoLockBtn').addEventListener('click', (e) => {
        e.stopPropagation();
        state.videoLocked = true;
        videoHud.classList.add('hidden');
        videoUnlockBtn.classList.add('visible');
        showToast('Pantalla bloqueada contra toques');
      });

      videoUnlockBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        state.videoLocked = false;
        videoUnlockBtn.classList.remove('visible');
        videoHud.classList.remove('hidden');
      });

      videoOverlay.addEventListener('click', (e) => {
        if (e.target.closest('button') || e.target.closest('input')) return;
        if (state.videoLocked) {
          videoUnlockBtn.classList.toggle('visible');
          return;
        }
        state.videoHudVisible = !state.videoHudVisible;
        videoHud.classList.toggle('hidden', !state.videoHudVisible);
      });

      /* ================= INIT ================= */
      applyTheme(localStorage.getItem(STORAGE_KEYS.THEME) || 'yellow');
      renderEqUI();
      renderAllLists();
      restoreFilesFromDB();
      loadDownloadsFromDevice();
    })();

