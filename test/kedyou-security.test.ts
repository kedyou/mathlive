import {
  convertLatexToMarkup,
  convertLatexToSpeakableText,
} from '../src/public/mathlive-ssr';
import { Atom, fromJson } from '../src/core/atom';
import { Box } from '../src/core/box';
import { Context } from '../src/core/context';
import { toMathML } from '../src/formats/atom-to-math-ml';

//
// Kedyou: atoms pasted from the clipboard are deserialized from JSON, so they
// skip the validation done by the LaTeX parser.
//
describe('Deserialized atoms cannot add CSS declarations', () => {
  const INJECTION = 'red;position:fixed;inset:0;background:url(//evil/x)';

  const markup = (json: Record<string, unknown>) =>
    new Box(Atom.createBox(new Context(), fromJson([json]))).toMarkup();

  // Declarations that are part of the normal layout of some atoms (such as
  // `position:relative`) are fine.
  const expectNoInjection = (m: string) =>
    expect(m).not.toMatch(/position:fixed|inset|url\(|evil/);

  test.each(['color', 'backgroundColor'])('%s', (prop) => {
    const atom = (value: unknown) => ({
      type: 'mord',
      value: 'x',
      style: { [prop]: value },
    });

    expectNoInjection(markup(atom(INJECTION)));

    // The content is still rendered, without the invalid color
    expect(markup(atom(INJECTION))).toMatch('x');
    expect(markup(atom({ evil: 1 }))).toMatch('x');

    // Valid colors are preserved
    for (const color of ['red', '#ff0000', 'rgba(0, 0, 0, .5)', 'var(--c)'])
      expect(markup(atom(color))).toContain(`color:${color}`);
  });

  test('color of a rule', () => {
    const rule = (color: string) => ({
      type: 'mord',
      command: '\\rule',
      args: [0, 1, 1].map((dimension) => ({ dimension, unit: 'em' })),
      style: { color },
    });
    expectNoInjection(markup(rule(INJECTION)));
    expect(markup(rule('red'))).toContain('border-color:red');
  });

  test('column separator of an array', () => {
    const array = (separator: string) => ({
      type: 'array',
      environmentName: 'array',
      array: [[[{ type: 'mord', value: 'a' }], [{ type: 'mord', value: 'b' }]]],
      rowGaps: [],
      columns: [{ align: 'l' }, { separator }, { align: 'l' }],
    });
    expectNoInjection(markup(array('solid red;position:fixed;inset:0')));
    expect(markup(array('solid'))).toMatch(/border-right:[\d.]+em solid/);
    expect(markup(array('dashed'))).toMatch(/border-right:[\d.]+em dashed/);
  });

  test('colors in LaTeX are unchanged', () => {
    expect(convertLatexToMarkup('\\textcolor{red}{x}')).toMatch(
      /color:#[\da-f]{6}/
    );
    expect(convertLatexToMarkup('\\colorbox{yellow}{x}')).toMatch(
      /background-color:#[\da-f]{6}/
    );
  });
});

//
// Kedyou: SSML output can be inserted in the document as markup by
// `renderMathInElement()`, so text from the LaTeX input must be escaped.
//
describe('Speakable text is escaped when the output is markup', () => {
  const TAG = '<img src=x onerror=alert(1)>';
  const root = globalThis as { MathfieldElement?: unknown };
  const saved = root.MathfieldElement;

  const speak = (latex: string, textToSpeechMarkup: string) => {
    root.MathfieldElement = { textToSpeechMarkup };
    return convertLatexToSpeakableText(latex);
  };

  afterEach(() => {
    root.MathfieldElement = saved;
  });

  test.each([
    `\\text{${TAG}}`,
    // The characters after the first one of a text run
    `\\text{a${TAG}}`,
    `\\operatorname{\\text{${TAG}}}`,
    `\\operatorname*{\\text{${TAG}}}`,
    `\\mathop{\\text{${TAG}}}`,
    `\\mathit{\\text{${TAG}}}`,
    `\\mathrm{\\text{${TAG}}}`,
    `\\mathbb{\\text{${TAG}}}`,
    `x^{\\text{a${TAG}}}`,
    `\\frac{\\text{a${TAG}}}{2}`,
  ])('%s', (latex) => {
    const ssml = speak(latex, 'ssml');
    expect(ssml).not.toContain('<img');
    expect(ssml).toContain('&lt;img');
  });

  test('SSML markup and plain text are unchanged', () => {
    expect(speak('\\operatorname{lcm}', 'ssml')).toContain('lcm');
    expect(speak('x', 'ssml')).toContain(
      '<say-as interpret-as="character">x</say-as>'
    );
    // Without markup, the text is not HTML and is not escaped
    expect(speak('\\text{a<b}', '')).toContain('a<b');
  });
});

//
// Kedyou: the MathML output is markup, and atoms pasted from the clipboard are
// deserialized from JSON, so any of their properties can be an arbitrary value.
//
describe('Deserialized atoms are escaped in MathML', () => {
  const TAG = '<img src=x onerror=alert(1)>';
  const body = [{ type: 'mord', value: 'x' }];

  const mathml = (json: Record<string, unknown>) =>
    toMathML(fromJson([json]), { generateID: true });

  test.each([
    ['mpunct', { type: 'mpunct', command: TAG }],
    ['mop', { type: 'mop', command: TAG }],
    ['operator', { type: 'operator', command: TAG, symbol: TAG }],
    ['extensible-symbol', { type: 'extensible-symbol', command: TAG }],
    ['macro', { type: 'macro', command: TAG }],
    ['macro arguments', { type: 'macro', command: '\\a', args: TAG }],
    ['accent', { type: 'accent', accentChar: TAG, body }],
    ['command that is not a string', { type: 'mpunct', command: [TAG] }],
    [
      'line thickness',
      {
        type: 'genfrac',
        above: body,
        below: body,
        barThickness: { dimension: `1">${TAG}`, unit: 'pt' },
      },
    ],
  ])('%s', (_name, json) => {
    // Both when the atom is part of a list, and when it is converted directly
    expect(mathml(json)).not.toContain('<img');
    expect(toMathML(fromJson(json as any))).not.toContain('<img');
  });

  test.each([
    ['mord', { type: 'mord', value: '1' }],
    ['enclose', { type: 'enclose', notation: { box: true }, body }],
  ])('id of %s cannot add attributes', (_name, json) => {
    const atom = fromJson(json as any);
    atom.id = 'a" onclick="alert(1)';
    const m = toMathML([atom], { generateID: true });
    // Once the quoted attribute values are removed, no other attribute is left
    expect(m).toContain('extid="a&quot; onclick=&quot;alert(1)"');
    expect(m.replace(/"[^"]*"/g, '')).not.toContain('onclick');
  });
});
