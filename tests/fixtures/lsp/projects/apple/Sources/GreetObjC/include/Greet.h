// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors
#import <Foundation/Foundation.h>

@protocol Greeter <NSObject>
- (NSString *)greet;
@end

@interface Polite : NSObject <Greeter>
@end

NSString *run(id<Greeter> greeter);
