import { App as NativeApp } from '@capacitor/app';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { useEffect, useMemo, useRef, useState } from 'react';
import { reverseGeocode } from './api/nominatim';
import { isNativeApp } from './api/backend';
import { fetchNearbyPlaces, type PlacesResult } from './api/places';
import { dropOldSearches, findSavedSearch, saveSearch } from './api/placesCache';
import { AddPlaceModal } from './components/AddPlaceModal';
import { ConfigModal } from './components/ConfigModal';
import { Credits } from './components/Credits';
import { GroupVeto } from './components/GroupVeto';
import { LeftOutFavorites } from './components/LeftOutFavorites';
import { MapBoundary } from './components/MapBoundary';
import { PlacesMap } from './components/PlacesMap';
import { NotIncludedList } from './components/NotIncludedList';
import { ReceivedListModal } from './components/ReceivedListModal';
import { ResultCard } from './components/ResultCard';
import { RestaurantLegend } from './components/RestaurantLegend';
import { RouletteWheel } from './components/RouletteWheel';
import { ShareListModal } from './components/ShareListModal';
import { WheelSource, type WheelMode } from './components/WheelSource';
import { WheelSize } from './components/WheelSize';
import { useBlacklist } from './hooks/useBlacklist';
import { useConfig } from './hooks/useConfig';
import { useFavorites, type NewPlace } from './hooks/useFavorites';
import { useGeolocation } from './hooks/useGeolocation';
import { useLastLocation } from './hooks/useLastLocation';
import { useRecentWinners } from './hooks/useRecentWinners';
import { I18nProvider, LANGUAGE_TAGS, TRANSLATIONS } from './i18n';
import type { LatLon, PlaceType, Restaurant, RouletteConfig } from './types';
import { favoriteToRestaurant, leftOutReason, withFound } from './utils/favorites';
import { mergeFoodCourtStalls } from './utils/foodCourtMerge';
import { isOpenAt } from './utils/hours';
import { generateMockRestaurants } from './utils/mockData';
import { readListLink } from './utils/sharedList';
import './App.css';

// Times Square, NYC - used only if the browser can't provide a location, so the app stays usable.
const FALLBACK_CENTER: LatLon = { lat: 40.758, lon: -73.9855 };

// Decides the 'mix' on the wheel: another one each time the app opens, but steady while it's open.
const MIX_SEED = Math.floor(Math.random() * 2 ** 31);
function mixRank(id: string): number {
  let h = MIX_SEED;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 2654435761) ^ (h >>> 13);
  return h >>> 0;
}

/** Leaves out recent winners, unless that would leave nothing to choose between. */
function skipRecent(list: Restaurant[], recentKey: string): { left: Restaurant[]; skipped: Restaurant[] } {
  const recent = new Set(recentKey.split(','));
  const left = list.filter((r) => !recent.has(r.id));
  return left.length < 2 ? { left: list, skipped: [] } : { left, skipped: list.filter((r) => recent.has(r.id)) };
}

function activeTypesFrom(config: ReturnType<typeof useConfig>['config']): PlaceType[] {
  return Object.entries(config.placeTypes)
    .filter(([, enabled]) => enabled)
    .map(([type]) => type as PlaceType);
}

function App() {
  const { config, updateConfig } = useConfig();
  const { position, error: geoError, loading: geoLoading, requestLocation } = useGeolocation();
  const { lastLocation, saveLastLocation } = useLastLocation();
  const { blacklist, toggleBlacklist } = useBlacklist();
  const { favorites, toggleFavorite, addPlace, addAll, refreshFrom } = useFavorites();
  const { recordWinner, forgetWinner, pickedWithin } = useRecentWinners();
  const [mode, setMode] = useState<WheelMode>('nearby');
  const modeRef = useRef(mode);
  const [showAddPlace, setShowAddPlace] = useState(false);

  /** Everything found around here, whatever the settings. */
  const [found, setFound] = useState<Restaurant[]>([]);
  const [fetchStatus, setFetchStatus] = useState<'idle' | 'loading' | 'success'>('idle');
  const [usingMockData, setUsingMockData] = useState(false);
  const [source, setSource] = useState<PlacesResult['source'] | null>(null);
  const [fetchErrorDetail, setFetchErrorDetail] = useState<string | null>(null);
  const [currentAddress, setCurrentAddress] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const forceSearch = useRef(false);
  /** When the list on screen was saved, if it didn't come from a new search. */
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set());
  const [selectedCuisines, setSelectedCuisines] = useState<Set<string>>(new Set());
  const [winner, setWinner] = useState<Restaurant | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [vetoTurn, setVetoTurn] = useState<number | null>(null);
  const [vetoedIds, setVetoedIds] = useState<Set<string>>(new Set());
  const listRef = useRef<HTMLDivElement>(null);
  const [showShareList, setShowShareList] = useState(false);
  const [received, setReceived] = useState(() => readListLink(window.location.hash));
  // While something is being decided, the places on the wheel must stay as they are.
  const busy = spinning || showResult || vetoTurn !== null;
  const [now, setNow] = useState(() => Date.now());

  // Places open and close, and recent winners come back, while the app stays open.
  useEffect(() => {
    if (busy) return;
    const update = () => setNow(Date.now());
    const timer = setInterval(update, 60_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [busy]);

  // A shared list arrives as a link: in the address bar on the website, from iOS in the app.
  useEffect(() => {
    const open = (url: string) => {
      const list = readListLink(url);
      if (!list) return;
      setReceived(list);
      setShowShareList(false);
      setShowAddPlace(false);
      setShowConfig(false);
    };
    if (isNativeApp) {
      const listener = NativeApp.addListener('appUrlOpen', ({ url }) => open(url));
      return () => void listener.then((l) => l.remove());
    }
    const onHash = () => open(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const t = TRANSLATIONS[config.language];

  useEffect(() => {
    document.documentElement.lang = LANGUAGE_TAGS[config.language];
  }, [config.language]);

  const activeTypes = useMemo(() => activeTypesFrom(config), [config]);

  const savedFallback: LatLon | null = lastLocation ? { lat: lastLocation.lat, lon: lastLocation.lon } : null;
  // Finding the location takes a few seconds, so start with the list saved for the last spot, if there is one.
  const [startPosition] = useState(() => {
    dropOldSearches();
    return savedFallback && findSavedSearch(savedFallback, config.language) ? savedFallback : null;
  });
  const startingFromSaved = !position && geoLoading && !!startPosition;
  const latestPosition: LatLon | null =
    position ?? (geoLoading ? startPosition : geoError ? (savedFallback ?? FALLBACK_CENTER) : null);
  // A new position can bring a new list: not while the wheel turns or the winner is showing.
  const [effectivePosition, setEffectivePosition] = useState(latestPosition);
  if (
    latestPosition &&
    !busy &&
    (latestPosition.lat !== effectivePosition?.lat || latestPosition.lon !== effectivePosition?.lon)
  ) {
    setEffectivePosition(latestPosition);
  }
  const usingSavedFallback = !position && !geoLoading && !!geoError && !!savedFallback;
  const usingDemoFallback = !position && !geoLoading && !!geoError && !savedFallback;

  // The phone's clock says nothing about places at the demo location.
  const onlyOpen = config.openNow && !usingDemoFallback;
  // The settings only choose from what was found, so changing them shows at once and costs nothing.
  const restaurants = useMemo(
    () =>
      mergeFoodCourtStalls(
        found.filter(
          (r) =>
            r.distanceMeters <= config.radiusMeters &&
            (activeTypes as string[]).includes(r.amenity) &&
            !(config.hideVenues && r.isVenue) &&
            !(onlyOpen && isOpenAt(r.hours, now) === false),
        ),
      ),
    [found, config.radiusMeters, activeTypes, config.hideVenues, onlyOpen, now],
  );
  const recentIds = pickedWithin(config.skipRecentDays, now);
  const recentKey = [...recentIds].join();

  useEffect(() => {
    if (!position) return;
    let cancelled = false;

    reverseGeocode(position, config.language).then((address) => {
      if (cancelled) return;
      setCurrentAddress(address);
      saveLastLocation({ lat: position.lat, lon: position.lon, address, savedAt: Date.now() });
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [position?.lat, position?.lon, config.language]);

  /** Back to the full wheel: nothing skipped, vetoed or won. */
  function resetWheel() {
    setExcludedIds(new Set());
    setVetoedIds(new Set());
    setVetoTurn(null);
    setWinner(null);
  }

  useEffect(() => {
    if (!effectivePosition) return;
    let cancelled = false;

    // A new list of nearby places doesn't concern someone who is spinning their favorites.
    const startOver = () => {
      setSelectedCuisines(new Set());
      if (modeRef.current === 'favorites') return;
      resetWheel();
      setShowResult(false);
    };
    const saved = forceSearch.current ? null : findSavedSearch(effectivePosition, config.language);
    forceSearch.current = false;
    if (saved) {
      setFound(saved.restaurants);
      setUsingMockData(false);
      setSource(saved.source);
      setSavedAt(saved.savedAt);
      setFetchErrorDetail(null);
      setFetchStatus('success');
      startOver();
      return;
    }

    setFetchStatus('loading');
    setSavedAt(null);

    fetchNearbyPlaces(effectivePosition, config.language, effectivePosition === FALLBACK_CENTER)
      .then((result) => {
        saveSearch(effectivePosition, config.language, result);
        if (cancelled) return;
        setFound(result.restaurants);
        refreshFrom(mergeFoodCourtStalls(result.restaurants));
        setUsingMockData(false);
        setSource(result.source);
        setFetchErrorDetail(null);
        setFetchStatus('success');
        startOver();
      })
      .catch((err) => {
        if (cancelled) return;
        setFound(generateMockRestaurants(effectivePosition, config.radiusMeters));
        setUsingMockData(true);
        setSource(null);
        setFetchErrorDetail(err instanceof Error ? err.message : String(err));
        setFetchStatus('success');
        startOver();
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectivePosition?.lat, effectivePosition?.lon, refreshToken, config.language]);

  const cuisineOptions = useMemo(() => {
    const set = new Set<string>();
    found.forEach((r) => r.cuisine && set.add(r.cuisine));
    return Array.from(set).sort();
  }, [found]);

  const favoriteIds = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites]);
  // Distances only mean something from a real position, not the demo one.
  const fromLat = usingDemoFallback ? undefined : effectivePosition?.lat;
  const fromLon = usingDemoFallback ? undefined : effectivePosition?.lon;
  const favoritePlaces = useMemo(() => {
    const from = fromLat != null && fromLon != null ? { lat: fromLat, lon: fromLon } : null;
    const here = new Map(from ? found.map((r) => [r.id, r]) : []);
    return favorites.map((f) => withFound(favoriteToRestaurant(f, from), here.get(f.id)));
  }, [favorites, fromLat, fromLon, found]);

  const nearbyAll = useMemo(() => {
    let list = restaurants.filter((r) => !blacklist.has(r.id));
    if (selectedCuisines.size > 0) {
      list = list.filter((r) => r.cuisine && selectedCuisines.has(r.cuisine));
    }
    const sorted = [...list].sort((a, b) => {
      if (config.sortMode === 'rating') {
        const ratingDiff = (b.rating ?? -1) - (a.rating ?? -1);
        if (ratingDiff !== 0) return ratingDiff;
      }
      if (config.sortMode === 'mix') return mixRank(a.id) - mixRank(b.id);
      return a.distanceMeters - b.distanceMeters;
    });
    // Places the user added near here always make it onto the wheel.
    const added = favoritePlaces.filter((r) => r.isCustom && r.distanceMeters <= config.radiusMeters);
    const { left, skipped } = skipRecent([...added, ...sorted], recentKey);
    const places = left.filter((r) => !excludedIds.has(r.id));
    return { places, skipped, added: places.filter((r) => r.isCustom).length };
  }, [restaurants, favoritePlaces, config.radiusMeters, excludedIds, selectedCuisines, config.sortMode, blacklist, recentKey]);
  const nearbyPool = useMemo(
    () => {
      const chosen = nearbyAll.places.slice(0, Math.max(config.maxWheelItems, nearbyAll.added));
      if (config.sortMode !== 'mix') return chosen;
      const mixed = chosen.slice(nearbyAll.added).sort((a, b) => a.distanceMeters - b.distanceMeters);
      return [...chosen.slice(0, nearbyAll.added), ...mixed];
    },
    [nearbyAll, config.maxWheelItems, config.sortMode],
  );

  const favoritesAll = useMemo(() => {
    const checked = favoritePlaces.map((place) => ({ place, reason: leftOutReason(place, config, selectedCuisines, onlyOpen ? now : null) }));
    const matching = checked.flatMap(({ place, reason }) => (reason ? [] : [place]));
    const leftOut = checked.flatMap(({ place, reason }) => (reason ? [{ place, reason }] : []));
    const { left, skipped } = skipRecent(matching, recentKey);
    return { places: left.filter((r) => !excludedIds.has(r.id)), skipped, leftOut, count: left.length };
  }, [favoritePlaces, config, selectedCuisines, excludedIds, onlyOpen, now, recentKey]);
  const candidates = mode === 'favorites' ? favoritesAll.places : nearbyPool;
  const skipped = mode === 'favorites' ? favoritesAll.skipped : nearbyAll.skipped;
  // Vetoed places leave a smaller wheel: nothing takes their spot, or the group would have to start over.
  const pool = useMemo(() => candidates.filter((r) => !vetoedIds.has(r.id)), [candidates, vetoedIds]);
  // Everyone gets a turn, and there's still something to spin for.
  const vetoNeeds = config.groupSize + 2;

  const notIncluded = useMemo(
    () => restaurants.filter((r) => blacklist.has(r.id)),
    [restaurants, blacklist],
  );

  /** Looks up where the user is and searches again, instead of using a saved list. */
  async function handleRefresh() {
    await requestLocation();
    forceSearch.current = true;
    setRefreshToken((n) => n + 1);
  }

  function handleSaveConfig(next: RouletteConfig) {
    updateConfig(next);
    resetWheel();
  }

  function startVeto() {
    resetWheel();
    setVetoTurn(1);
    listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /** One person's turn is over; `id` is what they took off, if anything. */
  function nextVeto(id?: string) {
    if (id) setVetoedIds((prev) => new Set(prev).add(id));
    if (vetoTurn !== null && vetoTurn < config.groupSize) setVetoTurn(vetoTurn + 1);
    else endVeto();
  }

  function endVeto() {
    setVetoTurn(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function closeReceived() {
    setReceived(null);
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function handleRespinExcluding() {
    setShowResult(false);
    // Once everything has been skipped, start over with the full wheel.
    if (winner) {
      forgetWinner(winner.id); // nobody is going there
      setExcludedIds((prev) => (pool.length > 1 ? new Set(prev).add(winner.id) : new Set()));
      if (pool.length <= 1) setVetoedIds(new Set());
    }
    setWinner(null);
  }

  function handleModeChange(next: WheelMode) {
    setMode(next);
    modeRef.current = next;
    resetWheel();
  }

  function handleToggleFavorite(r: Restaurant) {
    // Un-starring a place the user typed in deletes it, so check first.
    if (r.isCustom && favoriteIds.has(r.id) && !window.confirm(t.confirmDelete(r.name))) return;
    toggleFavorite(r);
    if (winner?.id === r.id && (r.isCustom || mode === 'favorites')) {
      setShowResult(false);
      setWinner(null);
    }
  }

  function handleAddPlace(place: NewPlace) {
    addPlace(place);
    setShowAddPlace(false);
    // Show the new place right away: without a location it's only on the favorites wheel.
    if (!place.location) handleModeChange('favorites');
  }

  function handleRespinFresh() {
    setShowResult(false);
    setWinner(null);
  }

  return (
    <I18nProvider value={t}>
    <div className="app-shell">
      <header className="app-header">
        <h1>🎡 NomSpin</h1>
        <button className="icon-button" disabled={spinning || vetoTurn !== null} onClick={() => setShowConfig(true)} aria-label={t.settings}>
          ⚙️
        </button>
      </header>

      <p className="tagline">
        {t.tagline(config.radiusMeters, config.groupSize, config.budgetPerPerson)}{' '}
        {mode === 'nearby' && fetchStatus === 'success' && nearbyAll.places.length > 0 && t.placesFound(nearbyAll.places.length)}
        {mode === 'favorites' && pool.length < favorites.length && t.favoritesOnWheel(pool.length, favorites.length)}{' '}
        {savedAt != null && t.savedList(new Date(savedAt).toLocaleDateString(LANGUAGE_TAGS[config.language], { month: 'short', day: 'numeric' }))}{' '}
        <button className="link-button" disabled={spinning || vetoTurn !== null || geoLoading || fetchStatus === 'loading'} onClick={handleRefresh}>
          {t.refreshList}
        </button>
      </p>

      {position && currentAddress && <p className="address-line">📍 {currentAddress}</p>}
      {usingSavedFallback && lastLocation?.address && (
        <p className="address-line">📍 {t.lastKnown} {lastLocation.address}</p>
      )}

      {startingFromSaved && lastLocation?.address && <p className="address-line">📍 {lastLocation.address}</p>}

      {geoLoading && !startingFromSaved && <p className="banner">📍 {t.findingLocation}</p>}
      {!geoLoading && geoError && (
        <p className="banner banner-warn">
          ⚠️ {t.geo[geoError]}{' '}
          <button className="link-button" onClick={requestLocation}>
            {t.tryAgain}
          </button>
        </p>
      )}
      {usingSavedFallback && (
        <p className="banner banner-warn">⚠️ {t.usingSavedLocation}</p>
      )}
      {usingDemoFallback && (
        <p className="banner banner-warn">⚠️ {t.usingDemoLocation}</p>
      )}
      {fetchStatus === 'loading' && <p className="banner">🍽️ {t.findingPlaces}</p>}
      {source === 'apple' && fetchStatus === 'success' && (
        <p className="banner">ℹ️ {t.viaApple}</p>
      )}
      {source === 'overpass-proxy' && fetchStatus === 'success' && (
        <p className="banner">ℹ️ {t.viaProxy}</p>
      )}
      {source === 'nominatim' && fetchStatus === 'success' && (
        <p className="banner banner-warn">
          ℹ️ {t.viaBackup}
        </p>
      )}
      {usingMockData && fetchStatus === 'success' && (
        <p className="banner banner-warn">
          ⚠️ {t.usingMock}
          {fetchErrorDetail && <span className="banner-detail">{fetchErrorDetail}</span>}
        </p>
      )}
      {fetchStatus === 'success' && restaurants.length === 0 && (
        <p className="banner banner-warn">
          😕 {t.noneFound(config.radiusMeters)}{' '}
          <button className="link-button" onClick={() => setShowConfig(true)}>
            {t.tryBiggerRadius}
          </button>
          .
        </p>
      )}

      <WheelSource mode={mode} favoriteCount={mode === 'favorites' ? pool.length : favoritesAll.count} hasFavorites={favorites.length > 0} disabled={spinning || vetoTurn !== null} onChange={handleModeChange} />

      {mode === 'nearby' && nearbyAll.places.length > 0 && (
        <WheelSize
          value={nearbyPool.length}
          available={nearbyAll.places.length}
          disabled={spinning || vetoTurn !== null}
          onChange={(maxWheelItems) => updateConfig({ ...config, maxWheelItems })}
        />
      )}

      {config.groupSize > 1 && candidates.length > 0 && (
        <button
          className="veto-button"
          disabled={spinning || vetoTurn !== null || candidates.length < vetoNeeds || (mode === 'nearby' && fetchStatus === 'loading')}
          onClick={startVeto}
        >
          {candidates.length < vetoNeeds ? t.vetoNeeds(vetoNeeds) : t.groupVeto}
        </button>
      )}

      <main className="content">
        <RouletteWheel
          items={pool}
          spinning={spinning}
          disabled={vetoTurn !== null || (mode === 'nearby' && fetchStatus === 'loading')}
          onSpinStart={() => {
            if (isNativeApp) Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
            setSpinning(true);
            setWinner(null);
          }}
          onSpinEnd={(w) => {
            if (isNativeApp) Haptics.notification({ type: NotificationType.Success }).catch(() => {});
            setSpinning(false);
            setWinner(w);
            recordWinner(w);
            setShowResult(true);
          }}
        />
        <div className="wheel-list" ref={listRef}>
          <GroupVeto
            turn={vetoTurn}
            people={config.groupSize}
            vetoed={vetoedIds.size}
            onPass={() => nextVeto()}
            onStop={endVeto}
            onUndo={() => setVetoedIds(new Set())}
          />
          <RestaurantLegend
            items={pool}
            winnerId={winner?.id}
            favoriteIds={favoriteIds}
            onToggleFavorite={handleToggleFavorite}
            onExclude={mode === 'nearby' ? toggleBlacklist : undefined}
            onVeto={vetoTurn !== null ? nextVeto : undefined}
            emptyText={mode === 'nearby' ? t.legendEmpty : favorites.length > 0 ? t.favoritesNoneMatch : t.favoritesEmpty}
          />
          <button className="add-place-button" disabled={spinning || vetoTurn !== null} onClick={() => setShowAddPlace(true)}>
            + {t.addPlace}
          </button>
          {mode === 'favorites' && favorites.length > 0 && (
            <button className="add-place-button" disabled={spinning || vetoTurn !== null} onClick={() => setShowShareList(true)}>
              {t.shareList}
            </button>
          )}
        </div>
      </main>

      {effectivePosition && (
        <MapBoundary>
          <PlacesMap
            center={effectivePosition}
            items={pool}
            winnerId={winner?.id}
            isLiveLocation={!!position}
            language={config.language}
          />
        </MapBoundary>
      )}

      {mode === 'favorites' && (
        <LeftOutFavorites items={favoritesAll.leftOut} radiusMeters={config.radiusMeters} onRemove={handleToggleFavorite} />
      )}

      <NotIncludedList title={t.skipped(skipped.length)} items={skipped} onInclude={forgetWinner} />

      {mode === 'nearby' && <NotIncludedList title={t.notIncluded(notIncluded.length)} items={notIncluded} onInclude={toggleBlacklist} />}

      {winner && showResult && (
        <ResultCard
          winner={winner}
          config={config}
          isFavorite={favoriteIds.has(winner.id)}
          onToggleFavorite={() => handleToggleFavorite(winner)}
          onRespinExcluding={handleRespinExcluding}
          onRespinFresh={handleRespinFresh}
          onClose={() => setShowResult(false)}
        />
      )}

      <Credits source={source} />

      {showAddPlace && (
        <AddPlaceModal position={position} onAdd={handleAddPlace} onClose={() => setShowAddPlace(false)} />
      )}

      {showShareList && <ShareListModal favorites={favorites} onClose={() => setShowShareList(false)} />}

      {received && (
        <ReceivedListModal
          list={received}
          favoriteIds={favoriteIds}
          onAdd={() => {
            addAll(received.places);
            closeReceived();
            setShowResult(false);
            handleModeChange('favorites');
          }}
          onClose={closeReceived}
        />
      )}

      {showConfig && (
        <ConfigModal
          config={config}
          cuisineOptions={cuisineOptions}
          selectedCuisines={selectedCuisines}
          onCuisinesChange={setSelectedCuisines}
          onSave={handleSaveConfig}
          onClose={() => setShowConfig(false)}
        />
      )}
    </div>
    </I18nProvider>
  );
}

export default App;
