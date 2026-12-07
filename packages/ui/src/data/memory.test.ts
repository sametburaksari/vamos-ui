import { describeDataStore } from "./testing";
import { memoryStore } from "./memory";

describeDataStore("memory", () => memoryStore());
