export function helloWorld(): string {
  return helper();
}

function helper(): string {
  return 'hello';
}

export class Counter {
  bump(): number {
    return helloWorld().length;
  }
}

export interface Named {
  name: string;
}
