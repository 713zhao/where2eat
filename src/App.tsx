import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { useEffect, useMemo, useRef, useState } from 'react';
import { reverseGeocode } from './api/nominatim';
import { isNativeApp } from './api/backend';
import { fetchNearbyPlaces, type PlacesResult } from './api/places';
import { dropOldSearches, findSavedSearch, saveSearch } from './api/placesCache';
import { AddPlaceModal } from './components/AddPlaceModal';
import { ConfigModal } from './components/ConfigModal';
import { Credits } from './components/Credits';
import { MapBoundary } from './components/MapBoundary';
import { PlacesMap } from './components/PlacesMap';
import { NotIncludedList } from './components/NotIncludedList';
import { ResultCard } from './components/ResultCard';
import { RestaurantLegend } from './components/RestaurantLegend';
import { RouletteWheel } from './components/RouletteWheel';
import { WheelSource, type WheelMode } from './components/WheelSource';
import { WheelSize } from './components/WheelSize';
import { useBlacklist } from './hooks/useBlacklist';
import { useConfig } from './hooks/useConfig';
import { useFavorites, type NewPlace } from './hooks/useFavorites';
import { useGeolocation } from './hooks/useGeolocation';
import { useLastLocation } from './hooks/useLastLocation';
import { I18nProvider, LANGUAGE_TAGS, TRANSLATIONS } from './i18n';
import type { LatLon, PlaceType, Restaurant, RouletteConfig } from './types';
import { favoriteToRestaurant } from './utils/favorites';
import { mergeFoodCourtStalls } from './utils/foodCourtMerge';
import { generateMockRestaurants } from './utils/mockData';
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
  const { favorites, toggleFavorite, addPlace, refreshFrom } = useFavorites();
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

  const t = TRANSLATIONS[config.language];

  useEffect(() => {
    document.documentElement.lang = LANGUAGE_TAGS[config.language];
  }, [config.language]);

  const activeTypes = useMemo(() => activeTypesFrom(config), [config]);
  // The settings only choose from what was found, so changing them shows at once and costs nothing.
  const restaurants = useMemo(
    () =>
      mergeFoodCourtStalls(
        found.filter((r) => r.distanceMeters <= config.radiusMeters && (activeTypes as string[]).includes(r.amenity)),
      ),
    [found, config.radiusMeters, activeTypes],
  );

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
    !spinning &&
    !showResult &&
    (latestPosition.lat !== effectivePosition?.lat || latestPosition.lon !== effectivePosition?.lon)
  ) {
    setEffectivePosition(latestPosition);
  }
  const usingSavedFallback = !position && !geoLoading && !!geoError && !!savedFallback;
  const usingDemoFallback = !position && !geoLoading && !!geoError && !savedFallback;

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

  useEffect(() => {
    if (!effectivePosition) return;
    let cancelled = false;

    // A new list of nearby places doesn't concern someone who is spinning their favorites.
    const startOver = () => {
      setSelectedCuisines(new Set());
      if (modeRef.current === 'favorites') return;
      setExcludedIds(new Set());
      setWinner(null);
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
    return favorites.map((f) => favoriteToRestaurant(f, from));
  }, [favorites, fromLat, fromLon]);

  const nearbyAll = useMemo(() => {
    let list = restaurants.filter((r) => !excludedIds.has(r.id) && !blacklist.has(r.id));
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
    const added = favoritePlaces.filter(
      (r) => r.isCustom && r.distanceMeters <= config.radiusMeters && !excludedIds.has(r.id),
    );
    return { places: [...added, ...sorted], added: added.length };
  }, [restaurants, favoritePlaces, config.radiusMeters, excludedIds, selectedCuisines, config.sortMode, blacklist]);
  const nearbyPool = useMemo(
    () => {
      const chosen = nearbyAll.places.slice(0, Math.max(config.maxWheelItems, nearbyAll.added));
      if (config.sortMode !== 'mix') return chosen;
      const mixed = chosen.slice(nearbyAll.added).sort((a, b) => a.distanceMeters - b.distanceMeters);
      return [...chosen.slice(0, nearbyAll.added), ...mixed];
    },
    [nearbyAll, config.maxWheelItems, config.sortMode],
  );

  const favoritesPool = useMemo(
    () => favoritePlaces.filter((r) => !excludedIds.has(r.id)),
    [favoritePlaces, excludedIds],
  );
  const pool = mode === 'favorites' ? favoritesPool : nearbyPool;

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
    if (mode === 'favorites') return;
    setExcludedIds(new Set());
    setWinner(null);
  }

  function handleRespinExcluding() {
    setShowResult(false);
    // Once everything has been skipped, start over with the full wheel.
    if (winner) setExcludedIds((prev) => (pool.length > 1 ? new Set(prev).add(winner.id) : new Set()));
    setWinner(null);
  }

  function handleModeChange(next: WheelMode) {
    setMode(next);
    modeRef.current = next;
    setWinner(null);
    setExcludedIds(new Set());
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
        <button className="icon-button" disabled={spinning} onClick={() => setShowConfig(true)} aria-label={t.settings}>
          ⚙️
        </button>
      </header>

      <p className="tagline">
        {t.tagline(config.radiusMeters, config.groupSize, config.budgetPerPerson)}{' '}
        {mode === 'nearby' && fetchStatus === 'success' && nearbyAll.places.length > 0 && t.placesFound(nearbyAll.places.length)}{' '}
        {savedAt != null && t.savedList(new Date(savedAt).toLocaleDateString(LANGUAGE_TAGS[config.language], { month: 'short', day: 'numeric' }))}{' '}
        <button className="link-button" disabled={spinning || geoLoading || fetchStatus === 'loading'} onClick={handleRefresh}>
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

      <WheelSource mode={mode} favoriteCount={favorites.length} disabled={spinning} onChange={handleModeChange} />

      {mode === 'nearby' && nearbyAll.places.length > 0 && (
        <WheelSize
          value={nearbyPool.length}
          available={nearbyAll.places.length}
          disabled={spinning}
          onChange={(maxWheelItems) => updateConfig({ ...config, maxWheelItems })}
        />
      )}

      <main className="content">
        <RouletteWheel
          items={pool}
          spinning={spinning}
          disabled={mode === 'nearby' && fetchStatus === 'loading'}
          onSpinStart={() => {
            if (isNativeApp) Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
            setSpinning(true);
            setWinner(null);
          }}
          onSpinEnd={(w) => {
            if (isNativeApp) Haptics.notification({ type: NotificationType.Success }).catch(() => {});
            setSpinning(false);
            setWinner(w);
            setShowResult(true);
          }}
        />
        <div className="wheel-list">
          <RestaurantLegend
            items={pool}
            winnerId={winner?.id}
            favoriteIds={favoriteIds}
            onToggleFavorite={handleToggleFavorite}
            onExclude={mode === 'nearby' ? toggleBlacklist : undefined}
            emptyText={mode === 'favorites' ? t.favoritesEmpty : t.legendEmpty}
          />
          <button className="add-place-button" disabled={spinning} onClick={() => setShowAddPlace(true)}>
            + {t.addPlace}
          </button>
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

      {mode === 'nearby' && <NotIncludedList items={notIncluded} onInclude={toggleBlacklist} />}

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
