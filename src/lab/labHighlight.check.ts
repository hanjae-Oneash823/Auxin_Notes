// Runnable check for log highlights:
//   node --experimental-strip-types --no-warnings src/lab/labHighlight.check.ts
import { addHighlight, changeHighlight, countOccurrences, parseHighlight } from './labHighlight.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`labHighlight check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

equal(addHighlight('tau binds MAPT', 'binds', 0, 'yellow'), 'tau ==binds== MAPT', 'yellow needs no tag');
equal(addHighlight('tau binds MAPT', 'binds', 0, 'red'), 'tau =={red}binds== MAPT', 'other colours are tagged');
equal(addHighlight('a b a b', 'a', 1, 'yellow'), 'a b ==a== b', 'picks the requested occurrence');
equal(addHighlight('see [[MAPT]] here', 'MAPT here', 0, 'yellow'), null, 'a selection across a link is not in the source as-is');
equal(addHighlight('one\ntwo', 'one\ntwo', 0, 'blue'), '=={blue}one==\n=={blue}two==', 'highlights line by line');
equal(addHighlight('x  pad  y', ' pad ', 0, 'yellow'), 'x  ==pad==  y', 'trims the selection');
equal(changeHighlight('a ==b== c ==b==', 'b', 'yellow', 1, null), 'a ==b== c b', 'unwraps the requested occurrence');
equal(changeHighlight('a =={green}b==', 'b', 'green', 0, 'red'), 'a =={red}b==', 'recolours');
equal(changeHighlight('a =={green}b==', 'b', 'green', 0, 'yellow'), 'a ==b==', 'recolouring to yellow drops the tag');
equal(changeHighlight('a b', 'b', 'yellow', 0, null), null, 'nothing to change');
equal(parseHighlight('=={blue}idea=='), { color: 'blue', inner: 'idea' }, 'reads a tagged run');
equal(parseHighlight('==plain=='), { color: 'yellow', inner: 'plain' }, 'reads an untagged run');
equal(parseHighlight('=={purple}x=='), { color: 'yellow', inner: '{purple}x' }, 'unknown tags stay as text');
equal(countOccurrences('a b a', 'a'), 2, 'counts matches');
console.log('labHighlight check passed');
