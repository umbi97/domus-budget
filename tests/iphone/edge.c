// A finger that comes in from the edge of the screen of a simulated iPhone.
//
//   xcrun --sdk iphonesimulator clang edge.c -framework CoreFoundation -o edge
//   xcrun simctl spawn <iphone> ./edge
//
// It says "ready", then waits for one swipe on each line and answers "done",
// with how many milliseconds late its slowest frame was:
//   <from x> <from y> <to x> <to y> <seconds>
// Places go from 0 to 1, of the screen held upright. Where it does not move it
// is an ordinary touch.
//
// The touches of Apple's own test tools do not say that they begin at the edge,
// and the iPhone then takes three in four for a finger that is only passing. A
// real one says it on every frame. What it says was found by agent-device (MIT
// licence):
// https://github.com/callstack/agent-device/pull/4211
#include <CoreFoundation/CoreFoundation.h>
#include <dlfcn.h>
#include <mach/mach_time.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

typedef CFTypeRef Event;

enum { RANGE = 1 << 0, TOUCH = 1 << 1, POSITION = 1 << 2, FROM_THE_EDGE = 1 << 18, UP = 1 << 24, DOWN = 1 << 25, LEFT = 1 << 26, RIGHT = 1 << 27 };
enum { HAND = 3, FINGER = 2, RADIUS_1 = (11 << 16) | 20, RADIUS_2 = (11 << 16) | 21, ON_THE_SCREEN = (11 << 16) | 25 };
enum { DIGITIZER = 13, TOUCH_SCREEN = 4 };
static const double FRAME = 0.016;

static Event (*newHand)(CFAllocatorRef, uint64_t, uint32_t, uint32_t, uint32_t, uint32_t, uint32_t, double, double, double, double, double, Boolean, Boolean, uint32_t);
static Event (*newFinger)(CFAllocatorRef, uint64_t, uint32_t, uint32_t, uint32_t, double, double, double, double, double, Boolean, Boolean, uint32_t);
static void (*append)(Event, Event, uint32_t);
static void (*setInteger)(Event, uint32_t, long);
static void (*setFloat)(Event, uint32_t, double);
static void (*setSender)(Event, uint64_t);
static CFTypeRef (*newClient)(CFAllocatorRef);
static CFArrayRef (*copyServices)(CFTypeRef);
static CFTypeRef (*copyProperty)(CFTypeRef, CFStringRef);
static CFTypeRef (*registryId)(CFTypeRef);
static void (*dispatch)(CFTypeRef, Event);

static void *need(void *library, const char *name) {
  void *found = dlsym(library, name);
  if (!found) { fprintf(stderr, "this iOS has no %s\n", name); exit(1); }
  return found;
}

static int64_t number(CFTypeRef value, int64_t otherwise) {
  int64_t result = otherwise;
  if (value && CFGetTypeID(value) == CFNumberGetTypeID()) CFNumberGetValue(value, kCFNumberSInt64Type, &result);
  return result;
}

static int64_t property(CFTypeRef service, CFStringRef name) {
  CFTypeRef value = copyProperty(service, name);
  int64_t result = number(value, -1);
  if (value) CFRelease(value);
  return result;
}

// The touch screen there has been since the iPhone started.
static uint64_t touchScreen(CFTypeRef client) {
  uint64_t oldest = 0;
  CFArrayRef services = copyServices(client);
  for (CFIndex i = 0; services && i < CFArrayGetCount(services); i++) {
    CFTypeRef service = CFArrayGetValueAtIndex(services, i);
    if (property(service, CFSTR("PrimaryUsagePage")) != DIGITIZER || property(service, CFSTR("PrimaryUsage")) != TOUCH_SCREEN) continue;
    uint64_t id = (uint64_t)number(registryId(service), 0);
    if (id && (!oldest || id < oldest)) oldest = id;
  }
  if (services) CFRelease(services);
  return oldest;
}

static void touch(CFTypeRef client, uint64_t screen, double x, double y, uint32_t says, Boolean down) {
  uint64_t now = mach_absolute_time();
  Event hand = newHand(kCFAllocatorDefault, now, HAND, 0, 0, says, 0, x, y, 0, 0, 0, down, down, 0);
  Event finger = newFinger(kCFAllocatorDefault, now, 1, FINGER, says, x, y, 0, down ? 0.5 : 0, 0, down, down, 0);
  if (!hand || !finger) { fprintf(stderr, "this iOS makes no touches\n"); exit(1); }
  setInteger(hand, ON_THE_SCREEN, 1);
  setFloat(finger, RADIUS_1, 0.04);
  setFloat(finger, RADIUS_2, 0.04);
  append(hand, finger, 0);
  setSender(hand, screen);
  dispatch(client, hand);
  CFRelease(finger);
  CFRelease(hand);
}

// Gives back how late the slowest frame was, in seconds.
static double swipe(CFTypeRef client, uint64_t screen, double x, double y, double dx, double dy, double seconds) {
  uint32_t way = !dx && !dy ? 0 : FROM_THE_EDGE | ((dx < 0 ? -dx : dx) >= (dy < 0 ? -dy : dy) ? (dx >= 0 ? RIGHT : LEFT) : (dy >= 0 ? DOWN : UP));
  mach_timebase_info_data_t clock;
  mach_timebase_info(&clock);
  uint64_t start = mach_absolute_time();
  double latest = 0;
  touch(client, screen, x, y, RANGE | TOUCH | POSITION | way, true);
  for (double at = FRAME; at < seconds + FRAME; at += FRAME) {
    // Slow at first, like a finger: one that is far away at once was never at the edge.
    double part = at < seconds ? at / seconds : 1;
    mach_wait_until(start + (uint64_t)(at * 1e9) * clock.denom / clock.numer);
    double late = (double)(mach_absolute_time() - start) * clock.numer / clock.denom / 1e9 - at;
    if (late > latest) latest = late;
    touch(client, screen, x + dx * part * part, y + dy * part * part, POSITION | way, true);
  }
  mach_wait_until(start + (uint64_t)((seconds + 2 * FRAME) * 1e9) * clock.denom / clock.numer);
  touch(client, screen, x + dx, y + dy, RANGE | TOUCH | way, false);
  return latest;
}

static void say(const char *word) { printf("%s\n", word); fflush(stdout); }

int main(void) {
  say("started");
  void *library = dlopen("/System/Library/Frameworks/IOKit.framework/IOKit", RTLD_NOW);
  if (!library) { fprintf(stderr, "this iOS has no IOKit\n"); return 1; }
  newHand = need(library, "IOHIDEventCreateDigitizerEvent");
  newFinger = need(library, "IOHIDEventCreateDigitizerFingerEvent");
  append = need(library, "IOHIDEventAppendEvent");
  setInteger = need(library, "IOHIDEventSetIntegerValue");
  setFloat = need(library, "IOHIDEventSetFloatValue");
  setSender = need(library, "IOHIDEventSetSenderID");
  newClient = need(library, "IOHIDEventSystemClientCreate");
  copyServices = need(library, "IOHIDEventSystemClientCopyServices");
  copyProperty = need(library, "IOHIDServiceClientCopyProperty");
  registryId = need(library, "IOHIDServiceClientGetRegistryID");
  dispatch = need(library, "IOHIDEventSystemClientDispatchEvent");

  CFTypeRef client = newClient(kCFAllocatorDefault);
  uint64_t screen = client ? touchScreen(client) : 0;
  if (!screen) { fprintf(stderr, "no touch screen found\n"); return 1; }

  say("ready");

  char line[200];
  double x, y, toX, toY, seconds;
  while (fgets(line, sizeof line, stdin)) {
    if (sscanf(line, "%lf %lf %lf %lf %lf", &x, &y, &toX, &toY, &seconds) != 5) { say("what?"); continue; }
    printf("done %.0f\n", swipe(client, screen, x, y, toX - x, toY - y, seconds) * 1000);
    fflush(stdout);
  }
  return 0;
}
