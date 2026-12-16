import assert from 'assert';
import { describe, it } from 'node:test';
import { Parser } from 'grammarkdown';
import { getProductions, getMatchingRhsExpansionKeys, rhsMatches } from '../lib/lint/utils.js';

function parse(rhs: string) {
  const file = new Parser().parseSourceFile('test.grammar', 'Foo : ' + rhs);
  return getProductions([file]).get('Foo')!.rhses[0];
}

function keysFor(definition: string) {
  const rhs = parse(definition);
  return (sdo: string) => {
    const reference = parse(sdo);
    const keys = getMatchingRhsExpansionKeys(reference, rhs);
    assert.strictEqual(rhsMatches(reference, rhs), keys.length > 0);
    assert.strictEqual(new Set(keys).size, keys.length);
    return keys;
  };
}

describe('RHS coverage', () => {
  it('requires every written SDO symbol to occur in the definition', () => {
    assert.deepStrictEqual(keysFor('`a`')('`a` `b`?'), []);
    assert.deepStrictEqual(keysFor('one of `a` `c`')('one of `a` `b`'), []);
  });

  it('distinguishes omissions from optional symbols in the SDO', () => {
    const keys = keysFor('`a` `b`? `c`?');
    const matches = keys('`a` `c`?');
    assert.strictEqual(matches.length, 2);
    assert.deepStrictEqual(matches, [...keys('`a` `c`'), ...keys('`a`')]);
    assert.strictEqual(keysFor('`a`? `b`?')('[empty]').length, 1);
    assert.strictEqual(keysFor('[empty]')('[empty]').length, 1);
  });

  it('can skip an optional symbol even if it matches the next reference symbol', () => {
    const keys = keysFor('`a`? `a`');
    assert.strictEqual(keys('`a`').length, 1);
    assert.deepStrictEqual(keys('`a`? `a`'), [...keys('`a` `a`'), ...keys('`a`')]);
  });

  it('visits each definition form once even when symbols repeat', () => {
    const keys = keysFor('`a`? `a`?');
    const all = keys('`a`? `a`?');
    assert.strictEqual(all.length, 4);
    assert.deepStrictEqual(keys('`a`'), all.slice(1, 3));
  });
});
