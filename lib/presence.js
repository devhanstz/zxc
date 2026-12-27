// Always Online is OFF unless the number turns it on (".alwaysonline on"):
// an always-online linked device can stop the phone from showing notifications.
export const isActive = all => all?.alwaysonline?.alwaysonline === true;
