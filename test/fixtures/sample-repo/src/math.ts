export function helloWorld(): string {
  return 'hello';
}

export function add(a: number, b: number): number {
  return a + b;
}

function internalHelper() {
  return internalHelper;
}
