// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

#import "Counter.h"

NSInteger countTwice(Counter *counter) {
    [counter next];
    return [counter next];
}
