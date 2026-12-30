import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { useEffect, useMemo, useState } from 'react';
import { reverseGeocode } from './api/nominatim';
import { isNativeApp } from './api/backend';
import { fetchNearbyPlaces, type PlacesResult } from './api/places';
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
import { useBlacklist } from './hooks/useBlacklist';
import { useConfig } from './hooks/useConfig';
import { useFavorites, type NewPlace } from './hooks/useFavorites';
import { useGeolocation } from './hooks/useGeolocation';
import { useLastLocation } from './hooks/useLastLocation';
import { I18nProvider, LANGUAGE_TAGS, TRANSLATIONS } from './i18n';
import type { LatLon, PlaceType, Restaurant } from './types';
import { favoriteToRestaurant } from './utils/favorites';
import { mergeFoodCourtStalls } from './utils/foodCourtMerge';
import { generateMockRestaurants } from './utils/mockData';
import './App.css';

// Times Square, NYC - used only if the browser can't provide a location, so the app stays usable.
const FALLBACK_CENTER: LatLon = { lat: 40.758, lon: -73.9855 };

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
  const [showAddPlace, setShowAddPlace] = useState(false);

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [fetchStatus, setFetchStatus] = useState<'idle' | 'loading' | 'success' | 'empty'>('idle');
  const [usingMockData, setUsingMockData] = useState(false);
  const [source, setSource] = useState<PlacesResult['source'] | null>(null);
  const [fetchErrorDetail, setFetchErrorDetail] = useState<string | null>(null);
  const [currentAddress, setCurrentAddress] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set());
  const [selectedCuisines, setSelectedCuisines] = useState<Set<string>>(new Set());
  const [winner, setWinner] = useState<Restaurant | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [showConfig, setShowConfig] = useState(false);

  const t = TRANSLATIONS[config.language];

  useEffect(() => {
    document.documentElement.lang = LANGUAGE_TAGS[config.language];
  }, [config.language]);

  const activeTypes = useMemo(() => activeTypesFrom(config), [config]);
  const activeTypesKey = activeTypes.join(',');

  const savedFallback: LatLon | null = lastLocation ? { lat: lastLocation.lat, lon: lastLocation.lon } : null;
  const effectivePosition: LatLon | null =
    position ?? (!geoLoading && geoError ? (savedFallback ?? FALLBACK_CENTER) : null);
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

    setFetchStatus('loading');

    fetchNearbyPlaces(effectivePosition, config.radiusMeters, activeTypes, config.language)
      .then(({ restaurants: list, source }) => {
        if (cancelled) return;
        const merged = mergeFoodCourtStalls(list);
        setRestaurants(merged);
        refreshFrom(merged);
        setUsingMockData(false);
        setSource(source);
        setFetchErrorDetail(null);
        setFetchStatus(list.length === 0 ? 'empty' : 'success');
        setExcludedIds(new Set());
        setSelectedCuisines(new Set());
        setWinner(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setRestaurants(mergeFoodCourtStalls(generateMockRestaurants(effectivePosition, config.radiusMeters)));
        setUsingMockData(true);
        setSource(null);
        setFetchErrorDetail(err instanceof Error ? err.message : String(err));
        setFetchStatus('success');
        setExcludedIds(new Set());
        setSelectedCuisines(new Set());
        setWinner(null);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectivePosition?.lat, effectivePosition?.lon, config.radiusMeters, activeTypesKey, refreshToken, config.language]);

  const cuisineOptions = useMemo(() => {
    const set = new Set<string>();
    restaurants.forEach((r) => r.cuisine && set.add(r.cuisine));
    return Array.from(set).sort();
  }, [restaurants]);

  const favoriteIds = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites]);
  // Distances only mean something from a real position, not the demo one.
  const fromLat = usingDemoFallback ? undefined : effectivePosition?.lat;
  const fromLon = usingDemoFallback ? undefined : effectivePosition?.lon;
  const favoritePlaces = useMemo(() => {
    const from = fromLat != null && fromLon != null ? { lat: fromLat, lon: fromLon } : null;
    return favorites.map((f) => favoriteToRestaurant(f, from));
  }, [favorites, fromLat, fromLon]);

  const nearbyPool = useMemo(() => {
    let list = restaurants.filter((r) => !excludedIds.has(r.id) && !blacklist.has(r.id));
    if (selectedCuisines.size > 0) {
      list = list.filter((r) => r.cuisine && selectedCuisines.has(r.cuisine));
    }
    const sorted = [...list].sort((a, b) => {
      if (config.sortMode === 'rating') {
        const ratingDiff = (b.rating ?? -1) - (a.rating ?? -1);
        if (ratingDiff !== 0) return ratingDiff;
      }
      return a.distanceMeters - b.distanceMeters;
    });
    // Places the user added near here always make it onto the wheel.
    const added = favoritePlaces.filter(
      (r) => r.isCustom && r.distanceMeters <= config.radiusMeters && !excludedIds.has(r.id),
    );
    return [...added, ...sorted].slice(0, Math.max(config.maxWheelItems, added.length));
  }, [restaurants, favoritePlaces, config.radiusMeters, excludedIds, selectedCuisines, config.maxWheelItems, config.sortMode, blacklist]);

  const favoritesPool = useMemo(
    () => favoritePlaces.filter((r) => !excludedIds.has(r.id)),
    [favoritePlaces, excludedIds],
  );
  const pool = mode === 'favorites' ? favoritesPool : nearbyPool;

  const notIncluded = useMemo(
    () => restaurants.filter((r) => blacklist.has(r.id)),
    [restaurants, blacklist],
  );

  function handleRespinExcluding() {
    // Once everything has been skipped, start over with the full wheel.
    if (winner) setExcludedIds((prev) => (pool.length > 1 ? new Set(prev).add(winner.id) : new Set()));
    setWinner(null);
  }

  function handleModeChange(next: WheelMode) {
    setMode(next);
    setWinner(null);
    setExcludedIds(new Set());
  }

  function handleToggleFavorite(r: Restaurant) {
    // Un-starring a place the user typed in deletes it, so check first.
    if (r.isCustom && favoriteIds.has(r.id) && !window.confirm(t.confirmDelete(r.name))) return;
    toggleFavorite(r);
    if (winner?.id === r.id && (r.isCustom || mode === 'favorites')) setWinner(null);
  }

  function handleAddPlace(place: NewPlace) {
    addPlace(place);
    setShowAddPlace(false);
    // Show the new place right away: without a location it's only on the favorites wheel.
    if (!place.location) handleModeChange('favorites');
  }

  function handleRespinFresh() {
    setWinner(null);
  }

  return (
    <I18nProvider value={t}>
    <div className="app-shell">
      <header className="app-header">
        <h1>🎡 NomSpin</h1>
        <button className="icon-button" onClick={() => setShowConfig(true)} aria-label={t.settings}>
          ⚙️
        </button>
      </header>

      <p className="tagline">
        {t.tagline(config.radiusMeters, config.groupSize, config.budgetPerPerson)}{' '}
        <button className="link-button" onClick={() => setRefreshToken((t) => t + 1)}>
          {t.refreshList}
        </button>
      </p>

      {position && currentAddress && <p className="address-line">📍 {currentAddress}</p>}
      {usingSavedFallback && lastLocation?.address && (
        <p className="address-line">📍 {t.lastKnown} {lastLocation.address}</p>
      )}

      {geoLoading && <p className="banner">📍 {t.findingLocation}</p>}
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
      {fetchStatus === 'empty' && (
        <p className="banner banner-warn">
          😕 {t.noneFound(config.radiusMeters)}{' '}
          <button className="link-button" onClick={() => setShowConfig(true)}>
            {t.tryBiggerRadius}
          </button>
          .
        </p>
      )}

      <WheelSource mode={mode} favoriteCount={favorites.length} disabled={spinning} onChange={handleModeChange} />

      <main className="content">
        <RouletteWheel
          items={pool}
          spinning={spinning}
          onSpinStart={() => {
            if (isNativeApp) Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
            setSpinning(true);
            setWinner(null);
          }}
          onSpinEnd={(w) => {
            if (isNativeApp) Haptics.notification({ type: NotificationType.Success }).catch(() => {});
            setSpinning(false);
            setWinner(w);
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

      {winner && (
        <ResultCard
          winner={winner}
          config={config}
          isFavorite={favoriteIds.has(winner.id)}
          onToggleFavorite={() => handleToggleFavorite(winner)}
          onRespinExcluding={handleRespinExcluding}
          onRespinFresh={handleRespinFresh}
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
          onSave={updateConfig}
          onClose={() => setShowConfig(false)}
        />
      )}
    </div>
    </I18nProvider>
  );
}

export default App;
