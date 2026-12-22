import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '@pega/cosmos-react-core';
import { TILE_SIZE, computeViewport, type NearbyLocation, type Origin } from './utils';
import { StyledAttribution, StyledMap, StyledOrigin, StyledPin } from './styles';

type LocationMapProps = {
  origin: Origin;
  locations: NearbyLocation[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  height: string;
  pinLabel: (location: NearbyLocation, index: number) => string;
  mapLabel: string;
};

const DEFAULT_SIZE = { width: 480, height: 320 };

/*
 * A static map: OpenStreetMap tiles positioned with plain CSS, plus numbered pins.
 * It fits all results on screen; there is no pan or zoom, so no map library is needed.
 */
export const LocationMap = ({
  origin,
  locations,
  selectedId,
  onSelect,
  height,
  pinLabel,
  mapLabel,
}: LocationMapProps) => {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(DEFAULT_SIZE);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) setSize({ width: el.clientWidth, height: el.clientHeight });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const viewport = useMemo(
    () => computeViewport([origin, ...locations], size.width, size.height),
    [origin, locations, size.width, size.height],
  );
  const originPx = viewport.toPixel(origin);

  return (
    <StyledMap ref={ref} mapHeight={height} role='group' aria-label={mapLabel}>
      {viewport.tiles.map((tile) => (
        <img
          key={tile.key}
          className='tile'
          src={tile.src}
          alt=''
          loading='lazy'
          draggable={false}
          width={TILE_SIZE}
          height={TILE_SIZE}
          style={{ left: tile.left, top: tile.top, width: TILE_SIZE, height: TILE_SIZE }}
        />
      ))}
      <StyledOrigin style={{ left: originPx.x, top: originPx.y }} />
      {locations.map((location, index) => {
        const p = viewport.toPixel(location);
        const selected = location.id === selectedId;
        return (
          <StyledPin
            key={location.id}
            type='button'
            selected={selected}
            aria-label={pinLabel(location, index)}
            aria-pressed={selected}
            style={{ left: p.x, top: p.y }}
            onClick={() => onSelect(location.id)}
          >
            <svg width='30' height='38' viewBox='0 0 30 38' aria-hidden='true'>
              <path
                d='M15 37C15 37 2 23 2 14a13 13 0 0 1 26 0c0 9-13 23-13 23z'
                fill='currentColor'
                stroke='#fff'
                strokeWidth='2'
              />
              <text x='15' y='18.5' textAnchor='middle' fontSize='12' fontWeight='700' fill='#fff'>
                {index + 1}
              </text>
            </svg>
          </StyledPin>
        );
      })}
      <StyledAttribution>
        ©{' '}
        <Link href='https://www.openstreetmap.org/copyright' target='_blank'>
          OpenStreetMap
        </Link>{' '}
        contributors
      </StyledAttribution>
    </StyledMap>
  );
};

export default LocationMap;
