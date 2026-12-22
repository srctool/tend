// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors
#import "Greet.h"

@implementation Polite
- (NSString *)greet {
  return @"good day";
}
@end

NSString *run(id<Greeter> greeter) {
  return [greeter greet];
}

void start(void) {
  run([Polite new]);
}
