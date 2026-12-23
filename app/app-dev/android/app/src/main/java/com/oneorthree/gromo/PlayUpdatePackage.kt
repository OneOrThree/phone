package com.oneorthree.gromo

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.install.model.UpdateAvailability

class PlayUpdatePackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext) = listOf(PlayUpdateModule(context))

  override fun createViewManagers(context: ReactApplicationContext) =
    emptyList<ViewManager<*, *>>()
}

class PlayUpdateModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "CattusPlayUpdate"

  @ReactMethod
  fun availableVersionCode(promise: Promise) {
    // 단계적 배포와 국가 제한은 현재 Play 계정에 제공되는 결과를 따른다.
    try {
      AppUpdateManagerFactory.create(reactApplicationContext).appUpdateInfo
        .addOnSuccessListener { info ->
          promise.resolve(
            if (info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE)
              info.availableVersionCode().toString()
            else null
          )
        }
        .addOnFailureListener { promise.resolve(null) }
        .addOnCanceledListener { promise.resolve(null) }
    } catch (_: RuntimeException) {
      promise.resolve(null)
    }
  }
}
