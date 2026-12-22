// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

#import <Foundation/Foundation.h>

@protocol ObjcGreeter <NSObject>
- (NSString *)greet;
@end

@interface ObjcPolite : NSObject <ObjcGreeter>
@end

NSString *runObjc(id<ObjcGreeter> greeter);
