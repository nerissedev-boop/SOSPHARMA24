import { autresNumeros } from '../numeros';
import { messagePartage } from '../ecrans/Partage';

jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({}), useRouter: () => ({ back: jest.fn() }) }));

describe('Autres numéros d’une fiche', () => {
  it('écarte le numéro principal, même écrit autrement, et les doublons', () => {
    const autres = autresNumeros({
      telephone: '+2252722445566',
      telephones: [
        { numero: '+2252722445566', principal: true, whatsapp: false },
        { numero: '07 07 07 07 07', principal: false, whatsapp: true },
        { numero: '+2250707070707', principal: false, whatsapp: false },
        { numero: '27 22 44 55 66', principal: false, whatsapp: false },
      ],
    });
    expect(autres).toEqual([{ numero: '07 07 07 07 07', principal: false, whatsapp: true }]);
  });

  it('rien pour une fiche en cache d’une version qui ne recevait pas les numéros', () => {
    expect(autresNumeros({ telephone: '+2252722445566' })).toEqual([]);
  });

  it('le partage donne tous les numéros, séparés par « / »', () => {
    const message = messagePartage(
      {
        id: 'ph_1',
        nom: 'Pharmacie de la Paix',
        adresse: 'Rue des Jardins',
        telephone: '+2252722445566',
        latitude: null,
        longitude: null,
        telephones: [
          { numero: '+2252722445566', principal: true, whatsapp: false },
          { numero: '+2250707070707', principal: false, whatsapp: true },
        ],
      },
      'De garde',
      '+225',
    );
    const ligne = message.split('\n').find((l) => l.startsWith('Tél.'));
    expect(ligne).toMatch(/^Tél\. .*22 44 55 66 \/ .*07 07 07 07$/);
  });
});
