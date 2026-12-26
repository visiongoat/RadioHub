import { expect, it } from 'vitest';
import { similarStations, stationBaseName, stationGenres } from '../src/lib/similar-stations';

it('prefers ordered catalogue genres, normalizes legacy tags and keeps multiword styles distinct', () => {
  expect(stationGenres({ _id: 's', genres: ['Classic Rock', 'Rock'], tags: 'FM;classic-rock|rock;Pop' }))
    .toEqual(['classic-rock', 'rock', 'pop']);
  expect(stationGenres({ _id: 's', genre: 'Turkish_Pop', tags: 'pop' })).toEqual(['turkish-pop', 'pop']);
  expect(stationGenres({ _id: 's', tags: 'FM, HD, jazz' })).toEqual(['jazz']);
  expect(stationBaseName('راديو الرياضة')).toBe('راديو الرياضة');
});

it('deduplicates stations and streams across pools and ranks focused formats before mixed ones', () => {
  const radio = (name: string, tags = 'sports,talk') =>
    ({ _id: name, name, url: 'https://test.example/' + name, tags });
  const source = radio('Lig');
  const local = [
    radio('Mixed', 'sports,pop,country'), radio('Other', 'news,sports,talk'),
    radio('Sports', 'sports'), radio('A Spor'), radio('Gol'),
    { ...radio('Excluded'), isListVisible: false }, { ...radio('Dead'), url: '' }, { ...radio('Alias'), urlResolved: source.url },
    radio('Lig'), radio('Gol HD'), radio('OtherTalk', 'talk'),
  ];
  const global = [radio('Gol'), { ...radio('Mirror'), urlResolved: radio('Gol').url }, radio('Global')];
  expect(similarStations(source, stationGenres(source), [local, global]).map(row => row.name))
    .toEqual(['A Spor', 'Gol', 'Sports', 'Mixed', 'Other', 'Global']);
});
