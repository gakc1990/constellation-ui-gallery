import { fireEvent, render, screen, within } from '@testing-library/react';
import { composeStories } from '@storybook/react';
import * as DemoStories from './demo.stories';
import {
  buildOverpassQuery,
  computeViewport,
  formatDistance,
  getProviderFilters,
  haversineKm,
  isValidTagFilter,
  normalizePostalCode,
  sanitizeName,
  searchPlaces,
  clearCaches,
  toLocations,
} from './utils';

const { Default, FixedProvider, CustomBrand, ListOnly, DisplayOnly } = composeStories(DemoStories);

const getZip = () => screen.getByTestId('NearbyLocationsID') as HTMLInputElement;
const find = () => fireEvent.click(screen.getByRole('button', { name: /Find nearby/ }));
const resultList = () => screen.findByRole('list', { name: 'Nearby locations' });

test('finds UPS locations for a zip, sorted by distance, with numbered pins on the map', async () => {
  render(<Default />);
  expect(getZip()).toHaveValue('10001');
  find();
  const list = await resultList();
  const items = within(list).getAllByRole('button');
  expect(items).toHaveLength(5);
  /* closest first: the drop box with no name falls back to the provider name */
  expect(items[0]).toHaveTextContent('UPS');
  expect(items[1]).toHaveTextContent('The UPS Store');
  expect(items[1]).toHaveTextContent('120 West 31st Street, New York, NY 10001');
  expect(screen.getByText(/5 UPS locations within 10 mi of 10001/)).toBeVisible();
  expect(screen.getByRole('group', { name: 'Map of nearby locations' })).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: /^\d\. / })).toHaveLength(5);
  expect(screen.getByRole('link', { name: /^OpenStreetMap/ })).toHaveAttribute(
    'href',
    'https://www.openstreetmap.org/copyright',
  );
});

test('selecting a result highlights its pin and shows its links', async () => {
  render(<Default />);
  find();
  const list = await resultList();
  const second = within(list).getAllByRole('button')[1];
  fireEvent.click(second);
  expect(second).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: /^2\. The UPS Store/ })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('link', { name: /^Open in OpenStreetMap/ })).toHaveAttribute(
    'href',
    expect.stringContaining('openstreetmap.org/?mlat='),
  );
  expect(screen.getByRole('link', { name: '+1 212 555 0100' })).toBeInTheDocument();
});

test('the user can switch provider', async () => {
  render(<Default />);
  fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'fedex' } });
  find();
  const list = await resultList();
  expect(within(list).getAllByRole('button')).toHaveLength(2);
  expect(within(list).getAllByRole('button')[0]).toHaveTextContent('FedEx Office Print & Ship Center');
});

test('the user can type any name with "Other"', async () => {
  render(<Default />);
  fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'other' } });
  find();
  expect(await screen.findByText('Type a name or brand to search for.')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Name or brand'), { target: { value: 'Starbucks' } });
  find();
  const list = await resultList();
  expect(within(list).getAllByRole('button')[0]).toHaveTextContent('Starbucks');
});

test('validates the zip code before searching', () => {
  render(<Default />);
  fireEvent.change(getZip(), { target: { value: '123' } });
  fireEvent.keyDown(getZip(), { key: 'Enter' });
  expect(screen.getByText('Enter a 5-digit zip code.')).toBeVisible();
  expect(screen.queryByRole('list', { name: 'Nearby locations' })).toBeNull();
});

test('reports an unknown zip code', async () => {
  render(<Default />);
  fireEvent.change(getZip(), { target: { value: '00000' } });
  find();
  expect(await screen.findByText('We could not find that zip code.')).toBeVisible();
});

test('reports when nothing is found', async () => {
  render(<Default />);
  fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'dhl' } });
  find();
  expect(await screen.findByText(/No locations found for DHL within 10 mi of 10001/)).toBeVisible();
});

test('a fixed provider hides the provider list', async () => {
  render(<FixedProvider />);
  expect(screen.queryByLabelText('Provider')).toBeNull();
  find();
  expect(await screen.findByText(/2 FedEx locations/)).toBeVisible();
});

test('a custom brand set by the author is searched by exact name', async () => {
  render(<CustomBrand />);
  find();
  expect(await screen.findByText(/1 Starbucks location within/)).toBeVisible();
});

test('list only, in kilometers', async () => {
  render(<ListOnly />);
  find();
  await resultList();
  expect(screen.queryByRole('group', { name: 'Map of nearby locations' })).toBeNull();
  expect(screen.getByText(/within 15 km of 10001/)).toBeVisible();
});

test('display-only mode shows just the zip code', () => {
  render(<DisplayOnly />);
  expect(screen.getByText('10001')).toBeVisible();
  expect(screen.queryByRole('button')).toBeNull();
});

const makePConnect = (withAddressProperty = true) => {
  const actions = { updateFieldValue: jest.fn(), triggerFieldChange: jest.fn() };
  const getPConnect = () =>
    ({
      getStateProps: () => ({ value: '.ZipCode' }),
      getActionsApi: () => actions,
      getLocalizedValue: (val: string) => val,
      getRawMetadata: () => ({
        config: withAddressProperty ? { selectedAddressProperty: '@P .SelectedAddress' } : {},
      }),
    }) as unknown as typeof PConnect;
  return { actions, getPConnect };
};

test('saves the chosen location to the configured property, and clears it on unselect', async () => {
  const { actions, getPConnect } = makePConnect();
  render(<Default getPConnect={getPConnect} />);
  find();
  const list = await resultList();
  const second = within(list).getAllByRole('button')[1];
  fireEvent.click(second);
  const saved = 'The UPS Store, 120 West 31st Street, New York, NY 10001';
  expect(actions.updateFieldValue).toHaveBeenCalledWith('.SelectedAddress', saved);
  expect(actions.triggerFieldChange).toHaveBeenCalledWith('.SelectedAddress', saved);
  expect(screen.getByTestId('NearbyLocationsID-saved')).toHaveTextContent(`Chosen location: ${saved}`);
  fireEvent.click(second);
  expect(actions.updateFieldValue).toHaveBeenLastCalledWith('.SelectedAddress', '');
});

test('choosing a pin on the map saves it too', async () => {
  const { actions, getPConnect } = makePConnect();
  render(<Default getPConnect={getPConnect} />);
  find();
  await resultList();
  fireEvent.click(screen.getByRole('button', { name: /^3\. UPS Access Point/ }));
  expect(actions.updateFieldValue).toHaveBeenCalledWith(
    '.SelectedAddress',
    'UPS Access Point, 400 8th Avenue, New York',
  );
});

test('a new search clears the previously chosen location', async () => {
  const { actions, getPConnect } = makePConnect();
  render(<Default getPConnect={getPConnect} />);
  find();
  const list = await resultList();
  fireEvent.click(within(list).getAllByRole('button')[1]);
  expect(screen.getByTestId('NearbyLocationsID-saved')).toBeInTheDocument();
  find();
  expect(actions.updateFieldValue).toHaveBeenLastCalledWith('.SelectedAddress', '');
  expect(screen.queryByTestId('NearbyLocationsID-saved')).toBeNull();
  const newList = await resultList();
  within(newList)
    .getAllByRole('button')
    .forEach((b) => expect(b).toHaveAttribute('aria-pressed', 'false'));
});

test('repeating the same search clears the chosen location when Pega reuses one PConnect object', async () => {
  const { actions, getPConnect } = makePConnect();
  const pConnect = getPConnect();
  render(<Default getPConnect={() => pConnect} />);
  find();
  const list = await resultList();
  fireEvent.click(within(list).getAllByRole('button')[1]);
  expect(screen.getByTestId('NearbyLocationsID-saved')).toBeInTheDocument();
  find();
  expect(actions.updateFieldValue).toHaveBeenLastCalledWith('.SelectedAddress', '');
  expect(actions.triggerFieldChange).toHaveBeenLastCalledWith('.SelectedAddress', '');
  expect(screen.queryByTestId('NearbyLocationsID-saved')).toBeNull();
  await resultList();
});

test('a new search leaves the property alone when nothing was chosen', async () => {
  const { actions, getPConnect } = makePConnect();
  render(<Default getPConnect={getPConnect} />);
  find();
  await resultList();
  find();
  await resultList();
  expect(actions.updateFieldValue).not.toHaveBeenCalledWith('.SelectedAddress', expect.anything());
});

test('shows the location saved earlier', () => {
  render(
    <Default
      selectedAddressProperty='FedEx Office, 350 7th Avenue, New York'
      getPConnect={makePConnect().getPConnect}
    />,
  );
  expect(screen.getByTestId('NearbyLocationsID-saved')).toHaveTextContent(
    'Chosen location: FedEx Office, 350 7th Avenue, New York',
  );
});

test('saves nothing but the zip when no address property is configured', async () => {
  const { actions, getPConnect } = makePConnect(false);
  render(<Default getPConnect={getPConnect} />);
  find();
  const list = await resultList();
  fireEvent.click(within(list).getAllByRole('button')[1]);
  expect(actions.updateFieldValue).not.toHaveBeenCalled();
  expect(screen.queryByTestId('NearbyLocationsID-saved')).toBeNull();
});

describe('utils', () => {
  test('normalizes postal codes', () => {
    expect(normalizePostalCode(' 10001 ', 'us')).toBe('10001');
    expect(normalizePostalCode('10001-1234', 'US')).toBe('10001');
    expect(normalizePostalCode('1000', 'us')).toBeNull();
    expect(normalizePostalCode('sw1a 1aa', 'gb')).toBe('SW1A 1AA');
    expect(normalizePostalCode('', 'gb')).toBeNull();
  });

  test('builds a safe Overpass query', () => {
    expect(sanitizeName('Star"bucks]; out;')).toBe('Starbucks out');
    expect(getProviderFilters('other', '  ')).toEqual([]);
    expect(getProviderFilters('custom', "Joe's & Co")).toEqual(['["brand"="Joe\'s & Co"]', '["name"="Joe\'s & Co"]']);
    expect(isValidTagFilter('["amenity"="charging_station"]')).toBe(true);
    expect(isValidTagFilter('["amenity"="x"];out;')).toBe(false);
    expect(getProviderFilters('custom', 'Shell', '["amenity"="fuel"]["brand"="Shell"]')).toEqual([
      '["amenity"="fuel"]["brand"="Shell"]',
    ]);
    expect(buildOverpassQuery(['["amenity"="pharmacy"]'], { lat: 40.5, lon: -73.25 }, 1609.4)).toBe(
      '[out:json][timeout:25];(nwr["amenity"="pharmacy"](around:1609,40.500000,-73.250000););out tags center 200;',
    );
  });

  test('computes and formats distances', () => {
    const km = haversineKm({ lat: 40.7484, lon: -73.9857 }, { lat: 40.7128, lon: -74.006 });
    expect(km).toBeGreaterThan(4.2);
    expect(km).toBeLessThan(4.4);
    expect(formatDistance(1.609344, 'mi')).toBe('1.0 mi');
    expect(formatDistance(23.4, 'km')).toBe('23 km');
  });

  test('turns elements into deduplicated, sorted locations inside the radius', () => {
    const origin = { lat: 0, lon: 0 };
    const locations = toLocations(
      [
        { type: 'node', id: 1, lat: 0.02, lon: 0, tags: { name: 'B', website: 'javascript:alert(1)' } },
        { type: 'way', id: 2, center: { lat: 0.01, lon: 0 }, tags: { brand: 'A', website: 'https://a.example' } },
        { type: 'node', id: 3, lat: 0.01, lon: 0, tags: { brand: 'A' } },
        { type: 'node', id: 4, lat: 1, lon: 1, tags: { name: 'Far' } },
        { type: 'relation', id: 5, tags: { name: 'No position' } },
      ],
      origin,
      10,
      10,
      'Fallback',
    );
    expect(locations.map((l) => l.name)).toEqual(['A', 'B']);
    expect(locations[0].website).toBe('https://a.example');
    expect(locations[1].website).toBeUndefined();
  });

  test('fits all points in the map viewport', () => {
    const points = [
      { lat: 40.7485, lon: -73.9939 },
      { lat: 40.77, lon: -73.97 },
      { lat: 40.73, lon: -74.01 },
    ];
    const vp = computeViewport(points, 480, 320);
    points.forEach((p) => {
      const { x, y } = vp.toPixel(p);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(480);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(320);
    });
    expect(vp.tiles.length).toBeGreaterThan(0);
    expect(vp.tiles[0].src).toMatch(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/);
  });

  test('falls back to the next Overpass endpoint when the first one is busy', async () => {
    clearCaches();
    const calls: string[] = [];
    const original = window.fetch;
    window.fetch = (async (url: string) => {
      calls.push(url);
      if (url.startsWith('https://busy')) return { ok: false, status: 502 } as Response;
      return {
        ok: true,
        status: 200,
        json: async () => ({ elements: [{ type: 'node', id: 1, lat: 1, lon: 1 }] }),
      } as Response;
    }) as typeof window.fetch;
    try {
      const elements = await searchPlaces('q', 'https://busy.example/api, https://ok.example/api', undefined, 0);
      expect(elements).toHaveLength(1);
      expect(calls).toEqual(['https://busy.example/api', 'https://busy.example/api', 'https://ok.example/api']);
      await expect(searchPlaces('q2', 'https://busy.example/api', undefined, 0)).rejects.toMatchObject({
        code: 'busy',
      });
    } finally {
      window.fetch = original;
    }
  });
});
