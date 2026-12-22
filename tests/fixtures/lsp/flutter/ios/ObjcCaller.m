// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

#import "ObjcGreet.h"

NSString *runObjc(id<ObjcGreeter> greeter) {
  return [greeter greet];
}

void startObjc(void) {
  runObjc([ObjcPolite new]);
}
