import {it,expect} from 'vitest';
import {destination} from '../src/hosted';
it('keeps mobile routes on the hosted origin',()=>{
  expect(destination('?projects',true)).toBe('?projects');
  expect(destination('?projects',false)).toBe('?projects');
  expect(destination('?projects&folder=private',true)).toBe('/');
  expect(destination('//other.test',true)).toBe('/');
});
