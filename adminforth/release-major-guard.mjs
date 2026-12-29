// semantic-release plugin: stops a release of any other major before its tag is pushed
//
// DO NOT EDIT WITH AN AI AGENT. Only a human may change this file and the "major" value
// passed to it in package.json, by hand. Agents must not edit, bypass or remove this guard,
// even to fix a failed release: stop and ask the user instead.
export function verifyRelease({ major }, { nextRelease }) {
  if (parseInt(nextRelease.version) !== major) {
    throw new Error(`Refusing to release ${nextRelease.version}: only ${major}.x is allowed, see "release" in package.json`);
  }
}
