import type { ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-webpack5';
import { PegaExtensionsNearbyLocations } from './index';
import { clearCaches } from './utils';

type StoryArgs = ComponentProps<typeof PegaExtensionsNearbyLocations> & {
  /** Story only: call the real OpenStreetMap services instead of the built-in sample data */
  liveData?: boolean;
};

export default {
  title: 'Fields/Nearby Locations',
  argTypes: {
    getPConnect: { table: { disable: true } },
    additionalProps: { table: { disable: true } },
    displayMode: { table: { disable: true } },
    provider: {
      control: 'select',
      options: ['ups', 'fedex', 'dhl', 'postoffice', 'pharmacy', 'custom'],
    },
    customProviderName: { if: { arg: 'provider', eq: 'custom' } },
    customTagFilter: { if: { arg: 'provider', eq: 'custom' } },
    distanceUnit: { control: 'inline-radio', options: ['mi', 'km'] },
    mapHeight: { if: { arg: 'showMap', truthy: true } },
    placeholder: { if: { arg: 'readOnly', truthy: false } },
    helperText: { if: { arg: 'readOnly', truthy: false } },
    required: { if: { arg: 'readOnly', truthy: false } },
    disabled: { if: { arg: 'readOnly', truthy: false } },
  },
  component: PegaExtensionsNearbyLocations,
} as Meta<StoryArgs>;

/* ---------- Sample data around zip 10001 (New York), used unless liveData is on ---------- */
const ORIGIN = { lat: 40.748485, lon: -73.993878 };
const place = (id: number, dLat: number, dLon: number, tags: Record<string, string>) => ({
  type: 'node',
  id,
  lat: ORIGIN.lat + dLat,
  lon: ORIGIN.lon + dLon,
  tags,
});
const SAMPLE: Record<string, ReturnType<typeof place>[]> = {
  UPS: [
    place(1, 0.004, 0.003, {
      name: 'The UPS Store',
      brand: 'The UPS Store',
      'addr:housenumber': '120',
      'addr:street': 'West 31st Street',
      'addr:city': 'New York',
      'addr:state': 'NY',
      'addr:postcode': '10001',
      opening_hours: 'Mo-Fr 08:00-19:00; Sa 09:00-17:00',
      phone: '+1 212 555 0100',
    }),
    place(2, -0.006, -0.008, {
      name: 'UPS Access Point',
      brand: 'UPS Access Point',
      'addr:housenumber': '400',
      'addr:street': '8th Avenue',
      'addr:city': 'New York',
      opening_hours: '24/7',
    }),
    place(3, 0.02, 0.025, {
      name: 'The UPS Store',
      brand: 'The UPS Store',
      'addr:housenumber': '575',
      'addr:street': 'Lexington Avenue',
      'addr:city': 'New York',
      website: 'https://www.example.com/ups-575-lexington',
    }),
    place(4, -0.001, 0.001, { operator: 'UPS', amenity: 'post_box' }),
    place(5, 0.03, 0.004, {
      name: 'UPS Customer Center',
      brand: 'UPS',
      'addr:housenumber': '643',
      'addr:street': 'West 43rd Street',
      'addr:city': 'New York',
    }),
  ],
  FedEx: [
    place(11, 0.002, 0.004, {
      name: 'FedEx Office Print & Ship Center',
      brand: 'FedEx Office',
      'addr:housenumber': '350',
      'addr:street': '7th Avenue',
      'addr:city': 'New York',
      opening_hours: 'Mo-Fr 07:00-23:00',
    }),
    place(12, -0.012, 0.01, { name: 'FedEx Ship Center', brand: 'FedEx', 'addr:street': 'West 33rd Street' }),
  ],
  post_office: [
    place(21, 0.001, -0.003, {
      name: 'James A. Farley Post Office',
      amenity: 'post_office',
      'addr:street': '9th Avenue',
    }),
  ],
  pharmacy: [
    place(31, -0.001, 0.0005, { name: 'Walgreens', brand: 'Walgreens', amenity: 'pharmacy' }),
    place(32, 0.003, -0.002, { name: 'CVS Pharmacy', brand: 'CVS Pharmacy', amenity: 'pharmacy' }),
  ],
  Starbucks: [place(41, 0.002, 0.002, { name: 'Starbucks', brand: 'Starbucks', 'addr:street': 'West 34th Street' })],
};

const jsonResponse = (data: unknown) => ({ ok: true, status: 200, json: async () => data }) as unknown as Response;

const sampleFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = String(input);
  if (url.includes('nominatim')) {
    if (url.includes('postalcode=00000')) return jsonResponse([]);
    return jsonResponse([
      { ...ORIGIN, lat: String(ORIGIN.lat), lon: String(ORIGIN.lon), display_name: '10001, New York' },
    ]);
  }
  const query = decodeURIComponent(String(init?.body ?? ''));
  const key = Object.keys(SAMPLE).find((k) => query.includes(`"${k}`) || query.includes(`="${k}"`));
  return jsonResponse({ elements: key ? SAMPLE[key] : [] });
};

const realFetch = typeof window !== 'undefined' ? window.fetch : undefined;

const setPCore = () => {
  window.PCore = {
    getComponentsRegistry: () => ({ getLazyComponent: (f: string) => f }),
    getEnvironmentInfo: () => ({ getTimeZone: () => 'local' }),
  } as unknown as typeof PCore;
};

const getPConnect = () =>
  ({
    getStateProps: () => ({ value: '.ZipCode' }),
    getActionsApi: () => ({
      updateFieldValue: () => {
        /* nothing */
      },
      triggerFieldChange: () => {
        /* nothing */
      },
    }),
    getLocalizedValue: (val: string) => val,
    /* The "Save the chosen location to" setting points to .SelectedAddress */
    getRawMetadata: () => ({ config: { selectedAddressProperty: '@P .SelectedAddress' } }),
    ignoreSuggestion: () => {
      /* nothing */
    },
    setInheritedProps: () => {
      /* nothing */
    },
    resolveConfigProps: () => {
      /* nothing */
    },
  }) as unknown as typeof PConnect;

type Story = StoryObj<StoryArgs>;

const baseArgs: StoryArgs = {
  label: 'Zip code',
  value: '10001',
  placeholder: 'e.g. 10001',
  helperText: '',
  validatemessage: '',
  hideLabel: false,
  disabled: false,
  readOnly: false,
  required: true,
  provider: 'ups',
  customProviderName: '',
  customTagFilter: '',
  allowProviderChoice: true,
  countryCode: 'us',
  searchRadius: 10,
  distanceUnit: 'mi',
  maxResults: 10,
  showMap: true,
  mapHeight: '22rem',
  overpassUrl: 'https://overpass-api.de/api/interpreter',
  selectedAddressProperty: '',
  testId: 'NearbyLocationsID',
  liveData: false,
  getPConnect,
};

const render: Story['render'] = ({ liveData, ...args }) => {
  setPCore();
  clearCaches();
  window.fetch = (liveData ? realFetch : sampleFetch) as typeof window.fetch;
  return <PegaExtensionsNearbyLocations {...args} getPConnect={args.getPConnect || getPConnect} />;
};

export const Default: Story = { render, args: baseArgs };

export const FixedProvider: Story = {
  render,
  args: { ...baseArgs, provider: 'fedex', allowProviderChoice: false, helperText: 'Nearest FedEx locations' },
};

export const CustomBrand: Story = {
  render,
  args: { ...baseArgs, provider: 'custom', customProviderName: 'Starbucks', allowProviderChoice: false },
};

export const ListOnly: Story = {
  render,
  args: { ...baseArgs, showMap: false, distanceUnit: 'km', searchRadius: 15 },
};

export const LiveOpenStreetMap: Story = {
  render,
  args: { ...baseArgs, liveData: true },
};

export const DisplayOnly: Story = {
  render,
  args: { ...baseArgs, displayMode: 'DISPLAY_ONLY' },
};
