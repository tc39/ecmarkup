import type {
  Production,
  ProductionBody,
  RightHandSide,
  OneOfList,
  SymbolSpan,
  LexicalSymbol,
  Terminal,
  Nonterminal,
  ButNotSymbol,
  OneOfSymbol,
  ArgumentList,
  SourceFile,
  Grammar as GrammarFile,
} from 'grammarkdown';
import type { Node as EcmarkdownNode } from 'ecmarkdown';

import { SyntaxKind, skipTrivia, NodeVisitor } from 'grammarkdown';
import * as emd from 'ecmarkdown';

export function getProductions(sourceFiles: readonly SourceFile[]) {
  const productions: Map<string, { production: Production; rhses: (RightHandSide | OneOfList)[] }> =
    new Map();
  sourceFiles.forEach(f =>
    f.elements.forEach(e => {
      if (e.kind !== SyntaxKind.Production) {
        // The alternatives supported by Grammarkdown are imports and defines, which ecma-262 does not use.
        throw new Error('Grammar contains non-production node ' + JSON.stringify(e));
      }
      if (typeof e.body === 'undefined') {
        throw new Error('production lacks body ' + JSON.stringify(e));
      }
      if (!productions.has(e.name.text!)) {
        productions.set(e.name.text!, { production: e, rhses: [] });
      }
      productions.get(e.name.text!)!.rhses.push(...productionBodies(e.body));
    }),
  );
  return productions;
}

function productionBodies(body: ProductionBody) {
  switch (body.kind) {
    case SyntaxKind.RightHandSideList:
      return body.elements!;
    case SyntaxKind.OneOfList:
    case SyntaxKind.RightHandSide:
      return [body];
    default:
      // @ts-expect-error
      throw new Error('unknown production body type ' + body.constructor.name);
  }
}

export function rhsMatches(a: RightHandSide | OneOfList, b: RightHandSide | OneOfList) {
  return getMatchingRhsExpansionKeys(a, b).length > 0;
}

// Return one opaque key for each expansion of the definition RHS that the
// reference RHS matches. For example, A C? matches the A and A C expansions
// of A B? C?. Compare keys only within the same definition RHS. Two pieces
// of an SDO overlap if they share a key for that RHS.
export function getMatchingRhsExpansionKeys(
  reference: RightHandSide | OneOfList,
  definition: RightHandSide | OneOfList,
): string[] {
  if (reference.kind === SyntaxKind.OneOfList && definition.kind === SyntaxKind.OneOfList) {
    if (reference.terminals === undefined || definition.terminals === undefined) {
      throw new Error('OneOfList must have terminals');
    }
    const terminals = new Set(definition.terminals.map(t => t.text));
    const keys = reference.terminals.map(t => t.text!);
    return keys.every(t => terminals.has(t)) ? keys : [];
  }
  if (reference.kind !== SyntaxKind.RightHandSide || definition.kind !== SyntaxKind.RightHandSide) {
    return [];
  }
  if (reference.head === undefined || definition.head === undefined) {
    throw new Error('RHS must have content');
  }
  if (reference.head.symbol.kind === SyntaxKind.EmptyAssertion && reference.head.next) {
    throw new Error('empty assertions should not have other content');
  }

  const referenceForms = expandOptionals(reference.head);
  const definitionForms = expandOptionals(definition.head);

  // The first expansion includes every symbol written in the reference.
  // Require that form to match so that A B? cannot match a definition of just A.
  if (!definitionForms.some(def => expansionMatches(referenceForms[0], def))) {
    return [];
  }
  return definitionForms.flatMap((def, index) =>
    referenceForms.some(ref => expansionMatches(ref, def)) ? [String(index)] : [],
  );
}

// Returns every form obtained by including or omitting each optional symbol.
// The first form always includes every optional symbol; getMatchingRhsExpansionKeys relies on this.
function expandOptionals(head: SymbolSpan): LexicalSymbol[][] {
  let forms: LexicalSymbol[][] = [[]];
  for (let span: SymbolSpan | undefined = head; span; span = span.next) {
    const { symbol } = span;
    if (symbol.kind === SyntaxKind.EmptyAssertion) {
      continue;
    }
    if ('questionToken' in symbol && symbol.questionToken !== undefined) {
      forms = forms.flatMap(form => [[...form, symbol], form]);
    } else {
      forms = forms.map(form => [...form, symbol]);
    }
  }
  return forms;
}

// A reference may omit assertions in the definition.
function expansionMatches(reference: LexicalSymbol[], definition: LexicalSymbol[]): boolean {
  let i = 0;
  for (const symbol of definition) {
    if (i < reference.length && symbolMatches(reference[i], symbol)) {
      ++i;
    } else if (
      symbol.kind !== SyntaxKind.NoSymbolHereAssertion &&
      symbol.kind !== SyntaxKind.LookaheadAssertion &&
      symbol.kind !== SyntaxKind.ProseAssertion
    ) {
      return false;
    }
  }
  return i === reference.length;
}

function symbolMatches(a: LexicalSymbol, b: LexicalSymbol): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  switch (a.kind) {
    case SyntaxKind.Terminal:
      return a.literal.text === (b as Terminal).literal.text;
    case SyntaxKind.Nonterminal:
      if (a.argumentList !== undefined) {
        if ((b as Nonterminal).argumentList === undefined) {
          return false;
        }
        if (!argumentListMatches(a.argumentList, (b as Nonterminal).argumentList!)) {
          return false;
        }
      }
      return a.name.text === (b as Nonterminal).name.text;
    case SyntaxKind.ButNotSymbol:
      if (a.right === undefined || (b as ButNotSymbol).right === undefined) {
        throw new Error('"but not" production cannot be empty');
      }
      return (
        symbolMatches(a.left, (b as ButNotSymbol).left) &&
        symbolMatches(a.right, (b as ButNotSymbol).right!)
      );
    case SyntaxKind.EmptyAssertion:
    case SyntaxKind.LookaheadAssertion:
    case SyntaxKind.ProseAssertion:
      return true;
    case SyntaxKind.OneOfSymbol:
      if (a.symbols === undefined || (b as OneOfSymbol).symbols === undefined) {
        throw new Error('"one of" production cannot be empty');
      }
      return (
        a.symbols.length === (b as OneOfSymbol).symbols!.length &&
        a.symbols.every((s, i) => symbolMatches(s, (b as OneOfSymbol).symbols![i]))
      );
    default:
      throw new Error('unknown symbol type ' + a.constructor.name);
  }
}

function argumentListMatches(a: ArgumentList, b: ArgumentList) {
  if (a.elements === undefined || b.elements === undefined) {
    throw new Error('argument lists must have elements');
  }
  return (
    a.elements.length === b.elements.length &&
    a.elements.every((ae, i) => {
      const be = b.elements![i];
      if (ae.operatorToken === undefined || be.operatorToken === undefined) {
        throw new Error('arguments must have operators');
      }
      if (ae.name === undefined || be.name === undefined) {
        throw new Error('arguments must have names');
      }
      return ae.operatorToken.kind === be.operatorToken.kind && ae.name.text === be.name.text;
    })
  );
}

// this is only for use with single-file grammars
export function getLocationInGrammarFile(file: SourceFile, pos: number) {
  const posWithoutWhitespace = skipTrivia(file.text, pos, file.text.length);
  const { line: gmdLine, character: gmdCharacter } = file.lineMap.positionAt(posWithoutWhitespace);
  // grammarkdown use 0-based line and column, we want 1-based
  return { line: gmdLine + 1, column: gmdCharacter + 1 };
}

class CollectNonterminalsFromGrammar extends NodeVisitor {
  declare grammar: GrammarFile;
  declare results: { name: string; loc: { line: number; column: number } }[];
  constructor(grammar: GrammarFile) {
    super();
    this.grammar = grammar;
    this.results = [];
  }
  visitProduction(node: Production): Production {
    this.results.push({
      name: node.name.text!,
      loc: getLocationInGrammarFile(this.grammar.sourceFiles[0], node.name.pos),
    });
    return super.visitProduction(node);
  }

  visitNonterminal(node: Nonterminal): Nonterminal {
    this.results.push({
      name: node.name.text!,
      loc: getLocationInGrammarFile(this.grammar.sourceFiles[0], node.name.pos),
    });
    return super.visitNonterminal(node);
  }
}

export function collectNonterminalsFromGrammar(grammar: GrammarFile) {
  const visitor = new CollectNonterminalsFromGrammar(grammar);
  grammar.rootFiles.forEach(f => {
    visitor.visitEach(f.elements);
  });
  return visitor.results;
}

export function collectNonterminalsFromEmd(
  emdNode: EcmarkdownNode | EcmarkdownNode[],
): { name: string; loc: { line: number; column: number } }[] {
  if (Array.isArray(emdNode)) {
    return emdNode.flatMap(collectNonterminalsFromEmd);
  }
  const results: ReturnType<typeof collectNonterminalsFromEmd> = [];
  emd.visit(emdNode, {
    enter(emdNode: EcmarkdownNode) {
      if (emdNode.name === 'pipe') {
        results.push({
          name: emdNode.nonTerminal,
          loc: {
            line: emdNode.location.start.line,
            column: emdNode.location.start.column + 1, // skip the pipe
          },
        });
      }
    },
  });
  return results;
}
