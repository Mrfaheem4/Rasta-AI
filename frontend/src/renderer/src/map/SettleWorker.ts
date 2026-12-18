// Runs the cannon-es settle off the main thread; the result is plain data (structured-cloneable).
import { planObstacles } from "./PropPlan";
import type { CityData } from "./Types";

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<CityData>) => void) | null;
  postMessage: (message: unknown) => void;
};

scope.onmessage = (event) => {
  scope.postMessage(planObstacles(event.data));
};
