import { describe, it } from 'node:test';
import {
  assertLint,
  assertLintFree,
  positioned,
  multipositioned,
  lintLocationMarker as M,
} from './utils.ts';

const grammar = `<emu-grammar type="definition">
    Foo :
      Bar
      \`(\` Bar \`)\`
      Bar Baz

    Bar : \`a\`

    Baz : \`b\`
  </emu-grammar>`;

const message =
  'this production does not need an explicit definition: chain productions implicitly apply the same operation with the same arguments to their sole nonterminal';

describe('unnecessary chain production definitions', () => {
  it('SDO without parameters', async () => {
    await assertLint(
      positioned`
        ${grammar}
        <emu-clause id="sec-example" type="sdo">
          <h1>Static Semantics: Example</h1>
          <dl class="header"></dl>
          <emu-grammar>Foo : ${M}Bar</emu-grammar>
          <emu-alg>
            1. Return Example of |Bar|.
          </emu-alg>
          <emu-grammar>Bar : \`a\`</emu-grammar>
          <emu-alg>
            1. Return *true*.
          </emu-alg>
        </emu-clause>
      `,
      {
        ruleId: 'unnecessary-chain-production-definition',
        nodeType: 'emu-grammar',
        message,
      },
    );
  });

  it('SDO with terminals in the chain production', async () => {
    await assertLint(
      positioned`
        ${grammar}
        <emu-clause id="sec-example" type="sdo">
          <h1>Static Semantics: Example</h1>
          <dl class="header"></dl>
          <emu-grammar>Foo : ${M}\`(\` Bar \`)\`</emu-grammar>
          <emu-alg>
            1. Return Example of |Bar|.
          </emu-alg>
          <emu-grammar>Bar : \`a\`</emu-grammar>
          <emu-alg>
            1. Return *true*.
          </emu-alg>
        </emu-clause>
      `,
      {
        ruleId: 'unnecessary-chain-production-definition',
        nodeType: 'emu-grammar',
        message,
      },
    );
  });

  it('SDO with one parameter', async () => {
    await assertLint(
      positioned`
        ${grammar}
        <emu-clause id="sec-example" type="sdo">
          <h1>Runtime Semantics: Example ( _x_ )</h1>
          <dl class="header"></dl>
          <emu-grammar>Foo : ${M}Bar</emu-grammar>
          <emu-alg>
            1. Return ? Example of |Bar| with argument _x_.
          </emu-alg>
          <emu-grammar>Bar : \`a\`</emu-grammar>
          <emu-alg>
            1. Return _x_.
          </emu-alg>
        </emu-clause>
      `,
      {
        ruleId: 'unnecessary-chain-production-definition',
        nodeType: 'emu-grammar',
        message,
      },
    );
  });

  it('SDO with multiple parameters', async () => {
    await assertLint(
      positioned`
        ${grammar}
        <emu-clause id="sec-example" type="sdo">
          <h1>Runtime Semantics: Example ( _x_, _y_ )</h1>
          <dl class="header"></dl>
          <emu-grammar>Foo : ${M}Bar</emu-grammar>
          <emu-alg>
            1. Return ? Example of |Bar| with arguments _x_ and _y_.
          </emu-alg>
          <emu-grammar>Bar : \`a\`</emu-grammar>
          <emu-alg>
            1. Return _x_ + _y_.
          </emu-alg>
        </emu-clause>
      `,
      {
        ruleId: 'unnecessary-chain-production-definition',
        nodeType: 'emu-grammar',
        message,
      },
    );
  });

  it('multiple chain productions sharing an algorithm', async () => {
    await assertLint(
      multipositioned`
        ${grammar}
        <emu-clause id="sec-example" type="sdo">
          <h1>Static Semantics: Example</h1>
          <dl class="header"></dl>
          <emu-grammar>
            Foo :
              ${M}Bar
              ${M}\`(\` Bar \`)\`
          </emu-grammar>
          <emu-alg>
            1. Return Example of |Bar|.
          </emu-alg>
          <emu-grammar>Bar : \`a\`</emu-grammar>
          <emu-alg>
            1. Return *true*.
          </emu-alg>
        </emu-clause>
      `,
      [
        {
          ruleId: 'unnecessary-chain-production-definition',
          nodeType: 'emu-grammar',
          message,
        },
        {
          ruleId: 'unnecessary-chain-production-definition',
          nodeType: 'emu-grammar',
          message,
        },
      ],
    );
  });

  it('chain and non-chain productions sharing an algorithm', async () => {
    await assertLint(
      positioned`
        ${grammar}
        <emu-clause id="sec-example" type="sdo">
          <h1>Static Semantics: Example</h1>
          <dl class="header"></dl>
          <emu-grammar>
            Foo :
              ${M}Bar
              Bar Baz
          </emu-grammar>
          <emu-alg>
            1. Return Example of |Bar|.
          </emu-alg>
          <emu-grammar>Bar : \`a\`</emu-grammar>
          <emu-alg>
            1. Return *true*.
          </emu-alg>
        </emu-clause>
      `,
      {
        ruleId: 'unnecessary-chain-production-definition',
        nodeType: 'emu-grammar',
        message,
      },
    );
  });

  it('negative: other steps', async () => {
    await assertLintFree(`
      ${grammar}
      <emu-clause id="sec-example" type="sdo">
        <h1>Static Semantics: Example</h1>
        <dl class="header"></dl>
        <emu-grammar>Foo : Bar</emu-grammar>
        <emu-alg>
          1. Assert: Example of |Bar| is *true*.
          1. Return Example of |Bar|.
        </emu-alg>
        <emu-grammar>Bar : \`a\`</emu-grammar>
        <emu-alg>
          1. Return *true*.
        </emu-alg>
      </emu-clause>
    `);
  });

  it('negative: other content in the step', async () => {
    await assertLintFree(`
      ${grammar}
      <emu-clause id="sec-example" type="sdo">
        <h1>Static Semantics: Example</h1>
        <dl class="header"></dl>
        <emu-grammar>Foo : Bar</emu-grammar>
        <emu-alg>
          1. Return « Example of |Bar| ».
        </emu-alg>
        <emu-grammar>Bar : \`a\`</emu-grammar>
        <emu-alg>
          1. Return *true*.
        </emu-alg>
      </emu-clause>
    `);
  });

  it('negative: different SDO invoked', async () => {
    await assertLintFree(`
      ${grammar}
      <emu-clause id="sec-other" type="sdo">
        <h1>Static Semantics: Other</h1>
        <dl class="header"></dl>
        <emu-grammar>Bar : \`a\`</emu-grammar>
        <emu-alg>
          1. Return *true*.
        </emu-alg>
      </emu-clause>
      <emu-clause id="sec-example" type="sdo">
        <h1>Static Semantics: Example</h1>
        <dl class="header"></dl>
        <emu-grammar>Foo : Bar</emu-grammar>
        <emu-alg>
          1. Return Other of |Bar|.
        </emu-alg>
      </emu-clause>
    `);
  });

  it('negative: different arguments', async () => {
    await assertLintFree(`
      ${grammar}
      <emu-clause id="sec-example" type="sdo">
        <h1>Runtime Semantics: Example ( _x_, _y_ )</h1>
        <dl class="header"></dl>
        <emu-grammar>Foo : Bar</emu-grammar>
        <emu-alg>
          1. Return ? Example of |Bar| with arguments _y_ and _x_.
        </emu-alg>
        <emu-grammar>Foo : \`(\` Bar \`)\`</emu-grammar>
        <emu-alg>
          1. Return ? Example of |Bar| with arguments _x_ and 0.
        </emu-alg>
        <emu-grammar>Bar : \`a\`</emu-grammar>
        <emu-alg>
          1. Return _x_ + _y_.
        </emu-alg>
      </emu-clause>
    `);
  });

  it('negative: missing arguments', async () => {
    await assertLintFree(`
      ${grammar}
      <emu-clause id="sec-example" type="sdo">
        <h1>Runtime Semantics: Example ( _x_, [ _y_ ] )</h1>
        <dl class="header"></dl>
        <emu-grammar>Foo : Bar</emu-grammar>
        <emu-alg>
          1. Return ? Example of |Bar| with argument _x_.
        </emu-alg>
        <emu-grammar>Bar : \`a\`</emu-grammar>
        <emu-alg>
          1. Return _x_.
        </emu-alg>
      </emu-clause>
    `);
  });

  it('negative: asserting normal completion', async () => {
    await assertLintFree(`
      ${grammar}
      <emu-clause id="sec-example" type="sdo">
        <h1>Runtime Semantics: Example</h1>
        <dl class="header"></dl>
        <emu-grammar>Foo : Bar</emu-grammar>
        <emu-alg>
          1. Return ! Example of |Bar|.
        </emu-alg>
        <emu-grammar>Bar : \`a\`</emu-grammar>
        <emu-alg>
          1. Return *true*.
        </emu-alg>
      </emu-clause>
    `);
  });

  it('negative: not a chain production', async () => {
    await assertLintFree(`
      ${grammar}
      <emu-clause id="sec-example" type="sdo">
        <h1>Static Semantics: Example</h1>
        <dl class="header"></dl>
        <emu-grammar>Foo : Bar Baz</emu-grammar>
        <emu-alg>
          1. Return Example of |Bar|.
        </emu-alg>
        <emu-grammar>Bar : \`a\`</emu-grammar>
        <emu-alg>
          1. Return *true*.
        </emu-alg>
      </emu-clause>
    `);
  });
});
