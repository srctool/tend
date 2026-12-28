// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

#import "Counter.h"

@implementation Counter {
    NSInteger _count;
}
- (NSInteger)next {
    return ++_count;
}
@end
