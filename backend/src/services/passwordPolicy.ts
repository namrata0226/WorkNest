/**
 * Rules beyond length: no common passwords dressed up with digits or symbols, no keyboard runs,
 * and nothing built from the person's own name or email. These are the passwords tried first in
 * credential-stuffing and guessing attacks.
 */

/** Base words of the most common passwords. Matched after digits and symbols are removed and leetspeak is undone. */
const COMMON = new Set([
  'password', 'passw', 'passwd', 'pass', 'pwd', 'welcome', 'welcom', 'qwerty', 'qwertyuiop', 'asdf', 'asdfgh', 'asdfghjkl', 'zxcvbn', 'zxcvbnm',
  'abc', 'abcd', 'abcdef', 'abcdefg', 'abcdefgh', 'admin', 'administrator', 'root', 'user', 'login', 'letmein', 'iloveyou', 'love', 'lovely',
  'monkey', 'dragon', 'master', 'sunshine', 'princess', 'football', 'baseball', 'cricket', 'soccer', 'shadow', 'superman', 'batman', 'trustno',
  'starwars', 'michael', 'jennifer', 'jordan', 'hello', 'hellow', 'freedom', 'whatever', 'secret', 'summer', 'winter', 'spring', 'autumn',
  'monday', 'friday', 'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
  'india', 'bharat', 'mumbai', 'delhi', 'bangalore', 'pune', 'hyderabad', 'chennai', 'kolkata', 'krishna', 'ganesh', 'sairam', 'omsairam',
  'company', 'office', 'work', 'worknest', 'leave', 'leavehub', 'hr', 'employee', 'manager', 'test', 'testing', 'tester', 'demo', 'guest',
  'changeme', 'default', 'temp', 'temporary', 'newpassword', 'mypassword', 'pass', 'passport', 'computer', 'internet', 'google', 'facebook',
  'samsung', 'apple', 'iphone', 'microsoft', 'windows', 'linux', 'access', 'secure', 'security', 'charlie', 'thomas', 'george', 'daniel',
  'ashley', 'jessica', 'pokemon', 'naruto', 'killer', 'hunter', 'ranger', 'buster', 'tigger', 'ginger', 'pepper', 'cheese', 'chocolate',
  'flower', 'angel', 'babygirl', 'princess', 'qazwsx', 'zaq', 'qwe', 'asd', 'aaa', 'abcabc', 'helloworld', 'happy', 'family', 'blessed',
]);

const KEYBOARD_RUNS = ['qwertyuiopasdfghjklzxcvbnm', 'abcdefghijklmnopqrstuvwxyz', '01234567890', '09876543210', 'qazwsxedcrfvtgbyhnujmikolp'];

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };

const lettersOnly = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
const unLeet = (s: string) => s.toLowerCase().replace(/[013457@$!]/g, (c) => LEET[c]);

/** True if the text is just one stretch of a keyboard row or the alphabet, forwards or backwards. */
function isRun(text: string): boolean {
  if (text.length < 4) return false;
  return KEYBOARD_RUNS.some((row) => row.includes(text) || [...row].reverse().join('').includes(text));
}

export interface PasswordOwner {
  email?: string | null;
  name?: string | null;
}

/** Returns why the password is unsafe, or null if it is acceptable. Length is checked separately, against the company setting. */
export function passwordProblem(password: string, owner: PasswordOwner = {}): string | null {
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Password must contain letters and numbers';
  if (new Set(password.toLowerCase()).size < 5) return 'Password uses too few different characters';

  const core = lettersOnly(password);
  // Leetspeak is undone only between the first and last letter, so trailing years and symbols are not read as letters.
  const coreLeet = lettersOnly(unLeet(password.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '')));
  if (COMMON.has(core) || COMMON.has(coreLeet)) return 'This password is too common. Avoid words like "password" or "welcome" with numbers added';
  if (core.length < 4 && !/[^A-Za-z0-9]/.test(password)) return 'Password is mostly numbers. Add more letters or a few words';
  if (isRun(core) || (core.length < 4 && isRun(password.replace(/[^0-9]/g, '')))) return 'Password follows a keyboard or alphabet sequence';

  const lowered = password.toLowerCase();
  const personal = [
    ...(owner.email ? [owner.email.split('@')[0]] : []),
    ...(owner.name ? owner.name.split(/\s+/) : []),
  ]
    .map((p) => lettersOnly(p))
    .filter((p) => p.length >= 4);
  if (personal.some((p) => lowered.includes(p) || core.includes(p))) return 'Password must not contain your name or email';
  return null;
}
