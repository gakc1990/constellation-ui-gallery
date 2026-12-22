import { defaultThemeProp } from '@pega/cosmos-react-core';
import styled, { css } from 'styled-components';

/* Search row: zip, optional provider list and the Find button wrap on narrow screens */
export const StyledSearchRow = styled.div(({ theme }) => {
  return css`
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: ${theme.base.spacing};

    & > * {
      flex: 0 1 14rem;
      min-width: 0;
    }

    & > button {
      flex: 0 0 auto;
    }
  `;
});
StyledSearchRow.defaultProps = defaultThemeProp;

/* List and map sit side by side and stack when there is no room */
export const StyledResults = styled.div(({ theme }) => {
  return css`
    display: flex;
    flex-wrap: wrap;
    gap: ${theme.base.spacing};
    margin-block-start: ${theme.base.spacing};

    & > * {
      flex: 1 1 18rem;
      min-width: 0;
    }
  `;
});
StyledResults.defaultProps = defaultThemeProp;

export const StyledList = styled.ol(({ theme }) => {
  return css`
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: calc(0.5 * ${theme.base.spacing});
  `;
});
StyledList.defaultProps = defaultThemeProp;

export const StyledResultButton = styled.button<{ selected: boolean }>(({ theme, selected }) => {
  const { palette } = theme.base;
  return css`
    width: 100%;
    display: flex;
    align-items: flex-start;
    gap: ${theme.base.spacing};
    padding: ${theme.base.spacing};
    text-align: start;
    font: inherit;
    color: inherit;
    cursor: pointer;
    background: ${palette['primary-background']};
    border: 0.0625rem solid ${selected ? palette.urgent : palette['border-line']};
    box-shadow: ${selected ? `inset 0 0 0 0.0625rem ${palette.urgent}` : 'none'};
    border-radius: calc(0.5 * ${theme.base['border-radius']});

    &:hover {
      border-color: ${palette.interactive};
    }

    &:focus-visible {
      outline: 0.125rem solid ${palette.interactive};
      outline-offset: 0.125rem;
    }
  `;
});
StyledResultButton.defaultProps = defaultThemeProp;

export const StyledNumber = styled.span<{ selected?: boolean }>(({ theme, selected }) => {
  const { palette } = theme.base;
  return css`
    flex: 0 0 1.75rem;
    height: 1.75rem;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-weight: ${theme.base['font-weight']['semi-bold']};
    color: #ffffff;
    background: ${selected ? palette.urgent : palette.interactive};
  `;
});
StyledNumber.defaultProps = defaultThemeProp;

export const StyledMap = styled.div<{ mapHeight: string }>(({ theme, mapHeight }) => {
  const { palette } = theme.base;
  return css`
    position: relative;
    overflow: hidden;
    height: ${mapHeight};
    min-height: 12rem;
    background: #e8eef2;
    border: 0.0625rem solid ${palette['border-line']};
    border-radius: calc(0.5 * ${theme.base['border-radius']});

    & img.tile {
      position: absolute;
      max-width: none;
      user-select: none;
      pointer-events: none;
    }
  `;
});
StyledMap.defaultProps = defaultThemeProp;

export const StyledPin = styled.button<{ selected: boolean }>(({ theme, selected }) => {
  const { palette } = theme.base;
  return css`
    position: absolute;
    transform: translate(-50%, -100%);
    width: 1.875rem;
    height: 2.375rem;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
    z-index: ${selected ? 3 : 2};
    color: ${selected ? palette.urgent : palette.interactive};

    & svg {
      display: block;
      filter: drop-shadow(0 0.0625rem 0.125rem rgb(0 0 0 / 35%));
    }

    &:focus-visible {
      outline: 0.125rem solid ${palette.interactive};
      outline-offset: 0.125rem;
    }
  `;
});
StyledPin.defaultProps = defaultThemeProp;

export const StyledOrigin = styled.span`
  position: absolute;
  transform: translate(-50%, -50%);
  width: 1rem;
  height: 1rem;
  border-radius: 50%;
  background: #1f2933;
  border: 0.1875rem solid #ffffff;
  box-shadow: 0 0 0 0.375rem rgb(31 41 51 / 20%);
  z-index: 1;
  pointer-events: none;
`;

export const StyledAttribution = styled.div`
  position: absolute;
  right: 0;
  bottom: 0;
  z-index: 4;
  padding: 0.125rem 0.375rem;
  font-size: 0.75rem;
  background: rgb(255 255 255 / 85%);
`;

export const StyledStatus = styled.div(({ theme }) => {
  const { palette } = theme.base;
  return css`
    margin-block-start: ${theme.base.spacing};
    padding: calc(2 * ${theme.base.spacing});
    text-align: center;
    border: 0.0625rem dashed ${palette['border-line']};
    border-radius: calc(0.5 * ${theme.base['border-radius']});
  `;
});
StyledStatus.defaultProps = defaultThemeProp;
