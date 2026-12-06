// Only these calculator routes are part of the first-party pilot.
const calculatorPaths=new Set(['/tools/risk-reward','/tools/pip','/tools/margin','/tools/breakeven','/tools/atr-stop','/tools/position-size']);
export function canUseApiPilot(path,claims={}){
 return calculatorPaths.has(path)&&claims.apiPilot===true;
}
