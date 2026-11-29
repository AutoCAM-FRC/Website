import * as camSchemas from "./cam";
import * as authSchemas from "./auth";
import * as coreSchemas from "./core";
import * as entitiesSchemas from "./entities";
import * as relationsSchemas from "./relations";

import * as guestSchemas from './guest';
import * as tutorialSchemas from "./tutorial";

export default {
  ...guestSchemas,
  ...tutorialSchemas,
  ...camSchemas,
  ...authSchemas,
  ...coreSchemas,
  ...entitiesSchemas,
  ...relationsSchemas
}
