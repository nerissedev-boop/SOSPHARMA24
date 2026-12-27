import { act, renderHook } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';

import type { EtatPosition } from '@/modules/releves/hooks/usePositionPrecise';

import { ATTENTE_POSITION_MS, champsPriseDeVue, useFacadeSurPlace, type PositionPhoto } from '../useFacadeSurPlace';

jest.mock('expo-image-picker', () => ({
  getCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchCameraAsync: jest.fn(),
}));

const DEBUT = Date.parse('2026-12-26T10:00:00Z');
const DUREE_PHOTO = 40_000;

/** Position reçue à cet instant. */
const position = (latitude: number, precision = 8): EtatPosition => ({ statut: 'ok', latitude, longitude: -3.98, precision, recueLe: Date.now(), simulee: false });

beforeEach(() => {
  jest.useFakeTimers({ now: DEBUT });
  jest.mocked(ImagePicker.launchCameraAsync).mockImplementation(async () => {
    jest.setSystemTime(Date.now() + DUREE_PHOTO);
    return { canceled: false, assets: [{ uri: 'file:///photo.jpg', width: 3000, height: 2000 }] } as ImagePicker.ImagePickerResult;
  });
});
afterEach(() => jest.useRealTimers());

async function photographier() {
  // Le suivi donnait déjà une bonne position avant l'ouverture de l'appareil photo.
  const vue = await renderHook(({ etat }: { etat: EtatPosition }) => useFacadeSurPlace(etat), { initialProps: { etat: position(5.1) } });
  await act(() => vue.result.current.photographier());
  return vue;
}

describe('Position prise avec la photo de la façade', () => {
  it('ignore la position reçue avant la photo et garde la première qui suit, avec l’heure de la photo', async () => {
    const { result, rerender } = await photographier();
    expect(result.current.facade).toMatchObject({ position: null, sansPosition: false });

    await rerender({ etat: position(5.36) });
    // L'usager repart avant d'envoyer : la position de la photo ne bouge plus.
    await rerender({ etat: position(5.9) });
    const facade = result.current.facade!;
    expect(champsPriseDeVue(facade, facade.position as PositionPhoto)).toMatchObject({
      gps_latitude: 5.36,
      precision_m: 8,
      releve_le: '2026-12-26T10:00:40Z',
      position_simulee: false,
    });
  });

  it('trop imprécise : cherche encore quelques secondes, puis demande de reprendre la photo', async () => {
    const { result, rerender } = await photographier();
    await rerender({ etat: position(5.36, 45) });
    expect(result.current.facade).toMatchObject({ position: null, sansPosition: false });

    await act(() => jest.advanceTimersByTime(ATTENTE_POSITION_MS));
    expect(result.current.facade?.sansPosition).toBe(true);
    // Bonne position, mais bien après la photo : l'usager peut être ailleurs.
    await rerender({ etat: position(5.9) });
    expect(result.current.facade?.position).toBeNull();
  });

  it('minuterie gelée en arrière-plan : une position reçue bien plus tard n’est pas prise', async () => {
    const { result, rerender } = await photographier();
    jest.setSystemTime(Date.now() + 10 * 60_000);
    await rerender({ etat: position(5.9) });
    expect(result.current.facade?.position).toBeNull();
  });

  it('reprendre la photo reprend la position, avec un nouvel identifiant', async () => {
    const { result, rerender } = await photographier();
    await rerender({ etat: position(5.36) });
    const premier = result.current.facade!.identifiant;

    await act(() => result.current.photographier());
    expect(result.current.facade?.position).toBeNull();
    await rerender({ etat: position(5.37) });
    expect(result.current.facade?.position?.latitude).toBe(5.37);
    expect(result.current.facade?.identifiant).not.toBe(premier);
  });
});
