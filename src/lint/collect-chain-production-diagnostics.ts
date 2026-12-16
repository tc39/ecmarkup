import type { default as Spec } from '../Spec';
import type { AlgorithmElementWithTree } from '../Algorithm';
import type { AugmentedGrammarEle } from '../Grammar';
import type { NonSeq, Seq } from '../expr-parser';

import { SyntaxKind } from 'grammarkdown';
import type { OneOfList, RightHandSide, SymbolSpan } from 'grammarkdown';
import { parse as parseExpr, isProsePart, isWhitespace } from '../expr-parser';
import { parseHeaderCached } from '../header-parser';
import { getLocationInGrammarFile, getProductions } from './utils';

// > Unless explicitly specified otherwise, all chain productions have an implicit definition for every operation that might be applied to that production's left-hand side nonterminal. The implicit definition simply reapplies the same operation with the same parameters, if any, to the chain production's sole right-hand side nonterminal and then returns the result.
export function collectChainProductionDiagnostics(spec: Spec, document: Document) {
  const clauses = document.querySelectorAll(
    'emu-clause[type="sdo"], emu-clause[type="syntax-directed operation"]',
  );
  for (const clause of clauses) {
    const header = [...clause.children].find(c => c.tagName === 'H1');
    if (header == null) {
      continue;
    }
    // other parts of ecmarkup report header parse failures, so we can just skip them here
    const { parseResult } = parseHeaderCached(header, spec);
    if (parseResult.type === 'failure') {
      continue;
    }
    const sdoName = parseResult.name;
    const paramNames = [...parseResult.params, ...parseResult.optionalParams].map(p => p.name);

    for (const grammarEle of clause.children) {
      if (grammarEle.tagName !== 'EMU-GRAMMAR' || !('grammarSource' in grammarEle)) {
        continue;
      }
      const alg = grammarEle.nextElementSibling;
      if (alg?.tagName !== 'EMU-ALG' || alg.hasAttribute('example')) {
        continue;
      }

      const grammarSource = (grammarEle as AugmentedGrammarEle).grammarSource;
      for (const { rhses } of getProductions([grammarSource]).values()) {
        for (const rhs of rhses) {
          const nonterminal = getChainNonterminal(rhs);
          if (
            nonterminal == null ||
            !isForwardingAlgorithm(alg, sdoName, paramNames, nonterminal)
          ) {
            continue;
          }
          const { line, column } = getLocationInGrammarFile(grammarSource, rhs.pos);
          spec.warn({
            type: 'contents',
            node: grammarEle,
            nodeRelativeLine: line,
            nodeRelativeColumn: column,
            ruleId: 'unnecessary-chain-production-definition',
            message:
              'this production does not need an explicit definition: chain productions implicitly apply the same operation with the same arguments to their sole nonterminal',
          });
        }
      }
    }
  }
}

function getChainNonterminal(rhs: RightHandSide | OneOfList): string | null {
  if (rhs.kind !== SyntaxKind.RightHandSide) {
    return null;
  }
  let nonterminal: string | null = null;
  for (let span: SymbolSpan | undefined = rhs.head; span != null; span = span.next) {
    const symbol = span.symbol;
    switch (symbol.kind) {
      case SyntaxKind.Terminal:
      case SyntaxKind.LookaheadAssertion:
      case SyntaxKind.NoSymbolHereAssertion:
        break;
      case SyntaxKind.Nonterminal: {
        if (nonterminal != null || symbol.questionToken != null) {
          return null;
        }
        nonterminal = symbol.name.text!;
        break;
      }
      default:
        return null;
    }
  }
  return nonterminal;
}

// Checks that the algorithm consists solely of `Return [?] SDOName of |Nonterminal| [with argument(s) _a_, _b_ and _c_].`, passing along exactly the SDO's own parameters.
function isForwardingAlgorithm(
  alg: Element,
  sdoName: string,
  paramNames: string[],
  nonterminal: string,
): boolean {
  const steps = (alg as AlgorithmElementWithTree).ecmarkdownTree?.contents.contents;
  if (steps?.length !== 1 || steps[0].sublist != null) {
    return false;
  }
  // Since this is the only operation name the parser knows about, any `sdo-call` in the result is a call to this SDO.
  const expr = parseExpr(steps[0].contents, new Set([sdoName]));
  if (expr.name === 'failure') {
    return false;
  }
  const items = nonWhitespaceItems(expr);
  if (items.length !== 3) {
    return false;
  }
  const [prefix, call, suffix] = items;
  if (
    prefix.name !== 'text' ||
    !/^Return (\? )?$/.test(prefix.contents.trimStart()) ||
    call.name !== 'sdo-call' ||
    suffix.name !== 'text' ||
    suffix.contents.trim() !== '.'
  ) {
    return false;
  }

  const parseNode = soleItem(call.parseNode);
  if (
    parseNode?.name !== 'pipe' ||
    parseNode.nonTerminal !== nonterminal ||
    parseNode.params ||
    parseNode.optional
  ) {
    return false;
  }

  return (
    call.arguments.length === paramNames.length &&
    call.arguments.every((arg, i) => {
      const item = soleItem(arg);
      return item?.name === 'underscore' && `_${item.contents}_` === paramNames[i];
    })
  );
}

function nonWhitespaceItems(seq: Seq): NonSeq[] {
  return seq.items.filter(i => !(isProsePart(i) && isWhitespace(i)));
}

function soleItem(seq: Seq): NonSeq | null {
  const items = nonWhitespaceItems(seq);
  return items.length === 1 ? items[0] : null;
}
