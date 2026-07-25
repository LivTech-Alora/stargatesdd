export function greet() {
  return shout('hi');
}

export function shout(msg) {
  return String(msg).toUpperCase();
}

export class Greeter {
  say() {
    return greet();
  }
}
