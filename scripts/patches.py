"""Store Chromium changes as an ordered series of binary-capable Git patches."""

import re
from pathlib import Path
from tempfile import TemporaryDirectory

DIRECTORY = Path(__file__).resolve().parents[1] / "patches"
LEGACY = DIRECTORY / "afterglow.patch"

# Each path belongs to one patch. Specific files precede their parent folders.
SERIES = {
    "009-strings": (
        b"chrome/app/chromium_strings.grd",
        b"chrome/app/settings_chromium_strings.grdp",
        b"chrome/browser/profiles/profile_attributes_entry.cc",
    ),
    "010-branding": (
        b"chrome/BUILD.gn",
        b"chrome/app/",
    ),
    "015-settings": (
        b"chrome/browser/resources/history/",
        b"chrome/browser/resources/settings/",
        b"chrome/browser/resources/password_manager/",
        b"chrome/browser/resources/signin/profile_picker/",
        b"chrome/browser/ui/webui/help/",
        b"chrome/browser/ui/webui/signin/profile_picker_ui.cc",
        b"chrome/browser/ui/webui/version/",
        b"ui/webui/resources/cr_elements/cr_shared_style_lit.css",
        b"ui/webui/resources/cr_elements/cr_toolbar/",
        b"ui/webui/resources/cr_elements/cr_drawer/",
    ),
    "020-features": (
        b"chrome/common/chrome_features.cc",
        b"chrome/browser/chrome_browser_field_trials.cc",
        b"chrome/browser/picture_in_picture/auto_picture_in_picture_tab_helper.cc",
        b"chrome/browser/picture_in_picture/auto_picture_in_picture_tab_helper.h",
        b"chrome/browser/ui/startup/first_run_service.cc",
        b"chrome/browser/ui/lens/lens_overlay_entry_point_controller.cc",
        b"chrome/browser/ui/lens/lens_search_controller.cc",
    ),
    "030-interface": (
        b"chrome/browser/resources/webui_browser/",
        b"third_party/lit/v3_0/lit.ts",
    ),
    "040-macos": (
        b"chrome/common/chrome_paths_mac.mm",
        b"chrome/browser/app_controller_mac.h",
        b"chrome/browser/app_controller_mac.mm",
        b"chrome/browser/chrome_browser_main_mac.h",
        b"chrome/browser/chrome_browser_main_mac.mm",
        b"chrome/browser/lifetime/application_lifetime_desktop.cc",
        b"chrome/browser/mac/code_sign_clone_manager.h",
        b"chrome/browser/mac/code_sign_clone_manager.mm",
        b"chrome/browser/mac/code_sign_clone_manager_unittest.mm",
        b"chrome/browser/renderer_host/chrome_render_widget_host_view_mac_delegate.mm",
        b"components/os_crypt/async/browser/keychain_key_provider.h",
        b"components/os_crypt/async/browser/keychain_key_provider.mm",
        b"components/os_crypt/async/browser/keychain_key_provider_unittest.mm",
        b"content/browser/browser_process_io_thread.cc",
        b"third_party/blink/renderer/modules/webgl/BUILD.gn",
        b"third_party/blink/renderer/modules/webgl/DEPS",
        b"third_party/blink/renderer/modules/webgl/webgl_rendering_context_webgpu_base.cc",
        b"ui/gl/init/BUILD.gn",
        b"ui/gl/init/gl_initializer_angle.cc",
        b"ui/gl/init/gl_initializer_angle.h",
        b"chrome/browser/ui/startup/startup_browser_creator.cc",
        b"chrome/browser/ui/cocoa/javascript_app_modal_dialog_cocoa.mm",
        b"components/remote_cocoa/app_shim/alert.h",
        b"components/remote_cocoa/app_shim/alert.mm",
        b"chrome/browser/ui/webui_browser/webui_browser_window_mac.mm",
        b"chrome/browser/ui/webui_browser/workspace_material_mac.h",
        b"chrome/browser/ui/webui_browser/workspace_material_mac.mm",
        b"components/remote_cocoa/app_shim/browser_native_widget_window_mac.h",
        b"components/remote_cocoa/app_shim/browser_native_widget_window_mac.mm",
        b"components/remote_cocoa/app_shim/native_widget_mac_nswindow.mm",
        b"components/remote_cocoa/app_shim/native_widget_ns_window_bridge.mm",
        b"content/browser/renderer_host/browser_compositor_view_mac.mm",
        b"content/browser/renderer_host/render_widget_host_view_mac.mm",
        b"ui/accelerated_widget_mac/ca_layer_tree_coordinator.h",
        b"ui/accelerated_widget_mac/ca_layer_tree_coordinator.mm",
        b"ui/accelerated_widget_mac/ca_layer_tree_unittest_mac.mm",
    ),
    "050-navigation": (
        b"chrome/browser/chrome_content_browser_client.cc",
        b"chrome/browser/ui/BUILD.gn",
        b"chrome/browser/ui/browser_actions.cc",
        b"chrome/browser/ui/browser_command_controller.cc",
        b"chrome/browser/ui/browser_commands.cc",
        b"chrome/browser/ui/browser_commands_mac.h",
        b"chrome/browser/ui/browser_commands_mac.mm",
        b"chrome/browser/ui/browser_web_contents_delegate/",
        b"chrome/browser/ui/navigator/browser_navigator.cc",
        b"chrome/browser/ui/navigator/BUILD.gn",
        b"chrome/browser/ui/tabs/tab_strip_api/tab_strip_model_impl/converters/BUILD.gn",
        b"chrome/browser/ui/tabs/tab_strip_api/tab_strip_model_impl/converters/event_transformation.cc",
        b"chrome/browser/ui/sad_tab_controller.cc",
        b"chrome/browser/ui/web_applications/web_app_launch_utils.cc",
        b"chrome/browser/ui/webui_browser/webui_browser.cc",
        b"chrome/browser/ui/webui_browser/webui_browser.h",
        b"components/browser_apis/tab_strip/tab_strip_api_data_model.mojom",
        b"content/renderer/render_frame_impl.cc",
        b"third_party/blink/public/mojom/window_features/window_features.mojom",
    ),
    "051-workspace-database": (
        b"chrome/browser/ui/webui_browser/workspace_database.cc",
        b"chrome/browser/ui/webui_browser/workspace_database.h",
        b"tools/metrics/histograms/metadata/sql/histograms.xml",
    ),
    "052-workspace-service": (
        b"chrome/browser/profiles/BUILD.gn",
        b"chrome/browser/profiles/chrome_browser_main_extra_parts_profiles.cc",
        b"chrome/browser/ui/webui_browser/workspace_factory.h",
        b"chrome/browser/ui/webui_browser/workspace_service.cc",
        b"chrome/browser/ui/webui_browser/workspace_service.h",
        b"chrome/browser/ui/webui_browser/workspace_handler.cc",
    ),
    "053-window": (
        b"chrome/browser/ui/webui_browser/webui_browser_window.cc",
        b"chrome/browser/ui/webui_browser/webui_browser_window.h",
        b"chrome/browser/ui/webui_browser/webui_browser_client_view.cc",
        b"chrome/browser/ui/webui_browser/webui_browser_client_view.h",
    ),
    "054-preferences": (
        b"chrome/browser/prefs/browser_prefs.cc",
        b"chrome/browser/ui/webui_browser/workspace_preferences.cc",
        b"chrome/browser/ui/webui_browser/private_suggestions.cc",
        b"chrome/browser/ui/webui_browser/webui_browser_web_contents_delegate.cc",
        b"chrome/browser/ui/webui_browser/webui_browser_web_contents_delegate.h",
    ),
    "055-extensions": (
        b"chrome/browser/resources/extensions/",
        b"chrome/browser/extensions/api/developer_private/extension_info_generator.cc",
        b"chrome/browser/extensions/extension_keybinding_registry.cc",
        b"chrome/browser/ui/extensions/BUILD.gn",
        b"chrome/browser/ui/extensions/extension_dialog_utils_views.cc",
        b"chrome/browser/ui/webui/webui_toolbar/webui_toolbar_extensions_container.cc",
        b"chrome/browser/ui/webui/webui_toolbar/webui_toolbar_extensions_container.h",
        b"chrome/browser/ui/webui_browser/extension_actions.cc",
        b"chrome/browser/ui/webui_browser/extension_actions.h",
    ),
    "056-workspace-tests": (
        b"chrome/browser/ui/webui_browser/afterglow_browser_test_utils.h",
        b"chrome/browser/ui/webui_browser/afterglow_browser_tests_main.cc",
        b"chrome/browser/ui/webui_browser/workspace_database_unittest.cc",
        b"content/public/test/browser_test_base.cc",
        b"ui/views/test/views_test_helper_mac.mm",
    ),
    "057-menus": (
        b"chrome/browser/ui/webui_browser/context_actions_mac.mm",
        b"chrome/browser/ui/webui_browser/workspace_menus_mac.mm",
        b"chrome/browser/ui/webui_browser/workspace_menus_mac_browsertest.mm",
    ),
    "058-restoration": (
        b"chrome/browser/sessions/session_restore.cc",
        b"chrome/browser/sessions/session_service_base.cc",
        b"chrome/browser/ui/webui_browser/workspace_session.h",
        b"components/performance_manager/graph/page_node_impl.cc",
        b"components/performance_manager/worker_watcher.cc",
        b"components/performance_manager/worker_watcher_unittest.cc",
        b"chrome/browser/ui/webui_browser/webui_browser_browsertest.cc",
        b"chrome/browser/ui/webui_browser/workspace_restore.cc",
        b"chrome/browser/ui/tabs/tab_strip_api/tab_strip_model_impl/converters/tab_converters.cc",
    ),
    "059-bindings": (
        b"chrome/browser/ui/webui_browser/browser.mojom",
        b"chrome/browser/ui/webui_browser/BUILD.gn",
        b"chrome/browser/ui/webui_browser/webui_browser_page_handler.h",
    ),
    "060-browser": (b"chrome/browser/ui/webui_browser/",),
    "063-downloads": (
        b"chrome/browser/ui/webui/downloads/",
        b"chrome/browser/resources/downloads/",
    ),
    "065-bubbles": (
        b"chrome/browser/ui/autofill/payments/chrome_payments_autofill_client.cc",
        b"chrome/browser/ui/performance_controls/BUILD.gn",
        b"chrome/browser/ui/performance_controls/memory_saver_bubble_controller.cc",
        b"chrome/browser/ui/qrcode_generator/",
        b"chrome/browser/ui/sharing_hub/",
        b"chrome/browser/ui/views/",
        b"chrome/browser/ui/webauthn/sheet_models.cc",
        b"chrome/browser/ui/webid/identity_dialog_controller.cc",
    ),
    "070-focus": (
        b"third_party/blink/public/web/web_plugin_container.h",
        b"third_party/blink/renderer/core/exported/web_plugin_container_impl.h",
        b"third_party/blink/renderer/modules/accessibility/ax_object.cc",
        b"components/surface_embed/",
        b"components/browser_apis/tab_strip/types/BUILD.gn",
        b"components/browser_apis/tab_strip/types/image_mojom_traits.cc",
        b"components/browser_apis/tab_strip/types/tab_strip_service_mojom_traits_unittest.cc",
        b"content/browser/media/session/media_session_controller.cc",
        b"content/browser/media/session/media_session_impl.cc",
        b"content/browser/renderer_host/render_frame_host_impl.cc",
        b"content/browser/surface_embed/",
        b"content/browser/web_contents/web_contents_impl.cc",
        b"content/public/browser/surface_embed_connector.h",
    ),
    "075-rendering": (
        b"cc/trees/compositor_commit_data.cc",
        b"cc/trees/compositor_commit_data.h",
        b"cc/trees/proxy_impl.cc",
        b"cc/trees/proxy_impl.h",
        b"third_party/blink/renderer/core/animation/compositor_animations.cc",
        b"third_party/blink/renderer/core/frame/web_frame_widget_impl.cc",
        b"third_party/blink/renderer/core/layout/DEPS",
        b"third_party/blink/renderer/core/layout/inline/line_break_candidate.cc",
        b"third_party/blink/renderer/core/layout/layout_view.cc",
        b"third_party/blink/renderer/core/layout/layout_view.h",
        b"third_party/blink/renderer/platform/graphics/color.cc",
    ),
    "080-developer": (
        b"chrome/browser/devtools/",
        b"chrome/browser/ui/browser_window/internal/browser_window_features.cc",
    ),
    "900-local": (),
}


def group_for(change):
    # --no-renames gives identical a/ and b/ paths, including embedded spaces.
    # Only ASCII file names are listed in SERIES. Git quotes unusual paths.
    header = change.partition(b"\n")[0].removeprefix(b"diff --git ")
    path = header.lstrip(b'"').removeprefix(b"a/")
    for name, paths in SERIES.items():
        for candidate in paths:
            if candidate.endswith(b"/"):
                if path.startswith(candidate):
                    return name
            elif path == candidate + b" b/" + candidate:
                return name
    return "900-local"


def split(patch):
    groups = {name: bytearray() for name in SERIES}
    # Git prefixes hunk lines, and binary payload lines contain no spaces.
    for change in re.split(rb"(?m)(?=^diff --git )", patch):
        if not change:
            continue
        if not change.startswith(b"diff --git "):
            raise ValueError("Expected a binary-capable Git diff.")
        groups[group_for(change)].extend(change)
    return {name: bytes(data) for name, data in groups.items() if data}


def ordered(patch):
    return b"".join(split(patch).values())


def load():
    files = [DIRECTORY / f"{name}.patch" for name in SERIES]
    parts = [path.read_bytes() for path in files if path.exists()]
    if LEGACY.exists():
        if parts:
            raise ValueError("Both legacy and numbered patches exist. Check patches/ before setup.")
        return ordered(LEGACY.read_bytes())
    return b"".join(parts)


def save(patch):
    parts = split(patch)
    DIRECTORY.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=DIRECTORY) as temp:
        for name, data in parts.items():
            output = DIRECTORY / f"{name}.patch"
            if not output.exists() or output.read_bytes() != data:
                (Path(temp) / name).write_bytes(data)
        for name in SERIES:
            path = DIRECTORY / f"{name}.patch"
            if (Path(temp) / name).exists():
                (Path(temp) / name).replace(path)
            elif name not in parts:
                path.unlink(missing_ok=True)
    LEGACY.unlink(missing_ok=True)
    return len(parts)
