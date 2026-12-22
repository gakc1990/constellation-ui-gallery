import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  withConfiguration,
  Button,
  FormField,
  Icon,
  Input,
  Link,
  Option,
  Progress,
  Select,
  Text,
  registerIcon,
  useUID,
} from '@pega/cosmos-react-core';
import * as searchIcon from '@pega/cosmos-react-core/lib/components/Icon/icons/search.icon';
import * as locationIcon from '@pega/cosmos-react-core/lib/components/Icon/icons/location.icon';
import LocationMap from './LocationMap';
import {
  OVERPASS_URL,
  PROVIDERS,
  LookupError,
  buildOverpassQuery,
  formatDistance,
  geocodePostalCode,
  getProviderFilters,
  normalizePostalCode,
  osmLink,
  searchPlaces,
  toKm,
  toLocations,
  type DistanceUnit,
  type NearbyLocation,
  type Origin,
  type ProviderKey,
} from './utils';
import { StyledList, StyledNumber, StyledResultButton, StyledResults, StyledSearchRow, StyledStatus } from './styles';
import '../shared/create-nonce';

registerIcon(searchIcon, locationIcon);

type NearbyLocationsProps = {
  getPConnect: () => typeof PConnect;
  /** Label of the zip code field */
  label: string;
  /** Zip / postal code (the property this field is bound to) */
  value: string;
  /** Helper text displayed below the field */
  helperText?: string;
  /** Placeholder displayed when the zip code is empty */
  placeholder?: string;
  /** Validation message from Pega - when set, the field is rendered in error state */
  validatemessage?: string;
  /** Visually hide the label (it remains available to assistive technology) */
  hideLabel: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  /** Provider searched by default */
  provider?: ProviderKey;
  /** Exact OpenStreetMap name or brand searched when provider is 'custom', e.g. Starbucks */
  customProviderName?: string;
  /** Advanced: raw Overpass tag filter used instead of the name when provider is 'custom', e.g. ["amenity"="charging_station"] */
  customTagFilter?: string;
  /** Let the end user pick the provider, or type any name */
  allowProviderChoice?: boolean;
  /** ISO 3166-1 alpha-2 country code used to look up the zip code */
  countryCode?: string;
  /** Search radius, in distanceUnit */
  searchRadius?: number | string;
  /** Unit for the radius and the distances shown */
  distanceUnit?: DistanceUnit;
  /** Maximum number of locations listed */
  maxResults?: number | string;
  /** Show the results on a map next to the list */
  showMap?: boolean;
  /** Map height (CSS length) */
  mapHeight?: string;
  /** Advanced: Overpass API endpoint, or a comma-separated list tried in order when a server is busy */
  overpassUrl?: string;
  /**
   * Text property that receives the chosen location ("name, address") when the user selects a result.
   * At runtime Constellation passes the property's current value here; the property reference itself
   * is read from the raw metadata.
   */
  selectedAddressProperty?: string;
  /** Test ID applied to the zip code input */
  testId?: string;
  /** display mode */
  displayMode?: 'DISPLAY_ONLY' | '';
  additionalProps?: any;
};

type SearchState =
  | { status: 'idle' }
  | { status: 'loading'; providerLabel: string }
  | { status: 'done'; origin: Origin; locations: NearbyLocation[]; providerLabel: string; zip: string }
  | { status: 'error'; messageKey: string };

const toBool = (v: unknown) => v === true || v === 'true';
const toNumber = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

// props passed in combination of props from property panel (config.json) and run time props from Constellation
export const PegaExtensionsNearbyLocations = (props: NearbyLocationsProps) => {
  const {
    getPConnect,
    label,
    value,
    helperText,
    placeholder,
    validatemessage,
    hideLabel = false,
    provider = 'ups',
    customProviderName = '',
    customTagFilter = '',
    countryCode = 'us',
    distanceUnit = 'mi',
    mapHeight = '22rem',
    overpassUrl = OVERPASS_URL,
    testId,
    displayMode,
    additionalProps,
  } = props;
  const [readOnly, required, disabled] = [props.readOnly, props.required, props.disabled].map(toBool);
  const allowProviderChoice = toBool(props.allowProviderChoice);
  const showMap = props.showMap === undefined ? true : toBool(props.showMap);
  const radius = toNumber(props.searchRadius, 10);
  const maxResults = Math.min(50, Math.round(toNumber(props.maxResults, 10)));

  const pConn = getPConnect();
  const actions = pConn.getActionsApi();
  const propName = pConn.getStateProps().value;
  /* A PROPERTY setting arrives resolved to its value; its reference ("@P .SelectedAddress") is in the raw metadata */
  const addressPropRef: string | undefined = (pConn.getRawMetadata?.()?.config as any)?.selectedAddressProperty;
  const addressPropName = typeof addressPropRef === 'string' ? addressPropRef.replace('@P ', '').trim() : '';
  const t = useCallback((key: string) => pConn.getLocalizedValue(key, '', '') || key, [pConn]);

  const zipId = useUID();
  const providerId = useUID();
  const otherId = useUID();

  const [zip, setZip] = useState(value || '');
  const [zipError, setZipError] = useState('');
  const [choice, setChoice] = useState<ProviderKey>(provider);
  const [otherName, setOtherName] = useState('');
  const [search, setSearch] = useState<SearchState>({ status: 'idle' });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const hasValueChangeRef = useRef(false);

  useEffect(() => setZip(value || ''), [value]);
  useEffect(() => setChoice(provider), [provider]);
  useEffect(() => () => abortRef.current?.abort(), []);

  /* Show the saved choice straight away; Constellation re-renders with the stored value afterwards */
  const [justSaved, setJustSaved] = useState<string | null>(null);
  useEffect(() => setJustSaved(null), [props.selectedAddressProperty]);
  const savedAddress = addressPropName ? (justSaved ?? props.selectedAddressProperty ?? '') : '';

  /* Select or unselect a result; when an address property is configured, save the choice to it */
  const selectLocation = useCallback(
    (location: NearbyLocation | null) => {
      setSelectedId(location?.id ?? null);
      if (!addressPropName || readOnly || disabled) return;
      const text = location ? [location.name, location.address].filter(Boolean).join(', ') : '';
      setJustSaved(text);
      actions.updateFieldValue(addressPropName, text);
      actions.triggerFieldChange(addressPropName, text);
    },
    [addressPropName, readOnly, disabled, actions],
  );

  const providerLabel = useCallback(
    (key: ProviderKey) => {
      if (key === 'custom') return customProviderName || t('Custom');
      if (key === 'other') return otherName.trim();
      return t(PROVIDERS[key]?.label ?? key);
    },
    [customProviderName, otherName, t],
  );

  const providerOptions = useMemo(() => {
    const options: Array<{ key: ProviderKey; label: string }> = (
      Object.keys(PROVIDERS) as Array<keyof typeof PROVIDERS>
    ).map((key) => ({ key, label: t(PROVIDERS[key].label) }));
    if (provider === 'custom' && (customProviderName || customTagFilter)) {
      options.push({ key: 'custom', label: customProviderName || t('Custom') });
    }
    options.push({ key: 'other', label: t('Other (type a name)') });
    return options;
  }, [provider, customProviderName, customTagFilter, t]);

  const activeProvider: ProviderKey = allowProviderChoice ? choice : provider;

  const runSearch = useCallback(async () => {
    const postalCode = normalizePostalCode(zip, countryCode);
    if (!postalCode) {
      setZipError(t(countryCode.toLowerCase() === 'us' ? 'Enter a 5-digit zip code.' : 'Enter a valid postal code.'));
      return;
    }
    const filters = getProviderFilters(
      activeProvider,
      activeProvider === 'other' ? otherName : customProviderName,
      customTagFilter,
    );
    if (filters.length === 0) {
      setZipError(t('Type a name or brand to search for.'));
      return;
    }
    setZipError('');
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const label = providerLabel(activeProvider);
    /* A new search starts over: the location chosen from the previous results no longer applies */
    if (savedAddress) selectLocation(null);
    else setSelectedId(null);
    setSearch({ status: 'loading', providerLabel: label });
    try {
      const origin = await geocodePostalCode(postalCode, countryCode, controller.signal);
      const radiusKm = toKm(radius, distanceUnit);
      const query = buildOverpassQuery(filters, origin, radiusKm * 1000);
      const elements = await searchPlaces(query, overpassUrl, controller.signal);
      const locations = toLocations(elements, origin, radiusKm, maxResults, label);
      if (!controller.signal.aborted) {
        setSearch({ status: 'done', origin, locations, providerLabel: label, zip: postalCode });
      }
    } catch (e) {
      if ((e as Error)?.name === 'AbortError' || controller.signal.aborted) return;
      const code = e instanceof LookupError ? e.code : 'network';
      const messageKey = {
        notFound: 'We could not find that zip code.',
        busy: 'The free OpenStreetMap service is busy. Try again in a minute.',
        network: 'The location service could not be reached. Try again later.',
      }[code];
      setSearch({ status: 'error', messageKey });
    }
  }, [
    zip,
    countryCode,
    activeProvider,
    otherName,
    customProviderName,
    customTagFilter,
    providerLabel,
    radius,
    distanceUnit,
    overpassUrl,
    maxResults,
    savedAddress,
    selectLocation,
    t,
  ]);

  if (displayMode === 'DISPLAY_ONLY') {
    return <Text>{value || '--'}</Text>;
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runSearch();
    }
  };

  const fieldError = zipError || validatemessage;
  const radiusText = `${radius} ${distanceUnit}`;
  const pinLabel = (l: NearbyLocation, i: number) =>
    `${i + 1}. ${l.name}, ${formatDistance(l.distanceKm, distanceUnit)}`;

  return (
    <div data-testid={testId ? `${testId}-container` : undefined}>
      <StyledSearchRow>
        <FormField
          id={zipId}
          label={label}
          labelHidden={hideLabel}
          info={fieldError || helperText || `${t('Searches within')} ${radiusText}`}
          status={fieldError ? 'error' : undefined}
          required={required}
          disabled={disabled}
          readOnly={readOnly}
        >
          <Input
            {...additionalProps}
            id={zipId}
            data-testid={testId}
            value={zip}
            placeholder={placeholder}
            inputMode={countryCode.toLowerCase() === 'us' ? 'numeric' : 'text'}
            autoComplete='postal-code'
            maxLength={10}
            status={fieldError ? 'error' : undefined}
            disabled={disabled}
            readOnly={readOnly}
            required={required}
            onKeyDown={onKeyDown}
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              setZip(e.currentTarget.value);
              setZipError('');
              if (value !== e.currentTarget.value) {
                actions.updateFieldValue(propName, e.currentTarget.value);
                hasValueChangeRef.current = true;
              }
            }}
            onBlur={(e: ChangeEvent<HTMLInputElement>) => {
              if ((!value || hasValueChangeRef.current) && !readOnly) {
                actions.triggerFieldChange(propName, e.currentTarget.value);
                hasValueChangeRef.current = false;
              }
            }}
          />
        </FormField>

        {allowProviderChoice && (
          <Select
            id={providerId}
            label={t('Provider')}
            value={choice}
            disabled={disabled}
            onChange={(e: ChangeEvent<HTMLSelectElement>) => {
              setChoice(e.currentTarget.value as ProviderKey);
              setZipError('');
            }}
          >
            {providerOptions.map((o) => (
              <Option key={o.key} value={o.key}>
                {o.label}
              </Option>
            ))}
          </Select>
        )}

        {allowProviderChoice && choice === 'other' && (
          <Input
            id={otherId}
            label={t('Name or brand')}
            value={otherName}
            placeholder={t('e.g. Starbucks')}
            disabled={disabled}
            onKeyDown={onKeyDown}
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              setOtherName(e.currentTarget.value);
              setZipError('');
            }}
          />
        )}

        <Button variant='primary' onClick={runSearch} disabled={disabled || search.status === 'loading'}>
          <Icon name='search' /> {t('Find nearby')}
        </Button>
      </StyledSearchRow>

      {savedAddress && (
        <Text
          variant='secondary'
          as='p'
          style={{ marginBlockStart: '0.5rem' }}
          data-testid={testId ? `${testId}-saved` : undefined}
        >
          <Icon name='location' /> {t('Chosen location')}: {savedAddress}
        </Text>
      )}

      <div aria-live='polite'>
        {search.status === 'loading' && (
          <StyledStatus>
            <Progress placement='inline' message={`${t('Searching for')} ${search.providerLabel}…`} />
          </StyledStatus>
        )}

        {search.status === 'error' && (
          <StyledStatus role='alert'>
            <Text status='error'>{t(search.messageKey)}</Text>
          </StyledStatus>
        )}

        {search.status === 'done' && search.locations.length === 0 && (
          <StyledStatus>
            <Text>
              {t('No locations found for')} {search.providerLabel} {t('within')} {radiusText} {t('of')} {search.zip}.{' '}
              {t('Try a larger radius or another provider.')}
            </Text>
          </StyledStatus>
        )}

        {search.status === 'done' && search.locations.length > 0 && (
          <>
            <Text variant='h4' as='p' style={{ marginBlockStart: '1rem' }}>
              {search.locations.length} {search.providerLabel}{' '}
              {search.locations.length === 1 ? t('location within') : t('locations within')} {radiusText} {t('of')}{' '}
              {search.zip}
            </Text>
            <StyledResults>
              <StyledList aria-label={t('Nearby locations')}>
                {search.locations.map((location, index) => {
                  const selected = location.id === selectedId;
                  return (
                    <li key={location.id}>
                      <StyledResultButton
                        type='button'
                        selected={selected}
                        aria-pressed={selected}
                        onClick={() => selectLocation(selected ? null : location)}
                      >
                        <StyledNumber selected={selected} aria-hidden='true'>
                          {index + 1}
                        </StyledNumber>
                        <span style={{ flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                          <Text variant='primary' style={{ fontWeight: 600 }}>
                            {location.name}
                          </Text>
                          {location.address && <Text variant='secondary'>{location.address}</Text>}
                          {location.openingHours && <Text variant='secondary'>{location.openingHours}</Text>}
                        </span>
                        <Text style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                          {formatDistance(location.distanceKm, distanceUnit)}
                        </Text>
                      </StyledResultButton>
                      {selected && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', padding: '0.5rem 0.75rem' }}>
                          <Link href={osmLink(location)} target='_blank'>
                            {t('Open in OpenStreetMap')}
                          </Link>
                          {location.phone && <Link href={`tel:${location.phone}`}>{location.phone}</Link>}
                          {location.website && (
                            <Link href={location.website} target='_blank'>
                              {t('Website')}
                            </Link>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </StyledList>
              {showMap && (
                <LocationMap
                  origin={search.origin}
                  locations={search.locations}
                  selectedId={selectedId}
                  onSelect={(id) =>
                    selectLocation(id === selectedId ? null : search.locations.find((l) => l.id === id) || null)
                  }
                  height={mapHeight}
                  pinLabel={pinLabel}
                  mapLabel={t('Map of nearby locations')}
                />
              )}
            </StyledResults>
          </>
        )}
      </div>
    </div>
  );
};

export default withConfiguration(PegaExtensionsNearbyLocations);
