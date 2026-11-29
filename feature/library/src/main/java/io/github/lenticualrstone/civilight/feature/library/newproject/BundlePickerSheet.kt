package io.github.lenticualrstone.civilight.feature.library.newproject

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.RadioRow
import io.github.lenticualrstone.civilight.designsystem.component.SheetHeader
import io.github.lenticualrstone.civilight.designsystem.component.SheetScrollBody
import io.github.lenticualrstone.civilight.designsystem.theme.FoldReveal
import io.github.lenticualrstone.civilight.domain.cast.field.FieldBundles
import io.github.lenticualrstone.civilight.domain.cast.field.FieldTemplates
import io.github.lenticualrstone.civilight.designsystem.component.SectionLabel
import io.github.lenticualrstone.civilight.model.app.FieldTemplate
import io.github.lenticualrstone.civilight.ui.security.TaskLabel
import io.github.lenticualrstone.civilight.domain.library.masking.ProjectProfile
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.project.FieldBundle
import io.github.lenticualrstone.civilight.navigation.SheetKey
import io.github.lenticualrstone.civilight.ui.feature.SheetScope
import io.github.lenticualrstone.civilight.ui.security.ProtectWindow
import io.github.lenticualrstone.civilight.ui.security.WindowProtection
import kotlinx.serialization.Serializable

/** `인물 항목` bundle picker of step 4 (LIB-12). */
@Serializable
data object BundlePickerSheet : SheetKey

/**
 * `기본` (default, never guessed from 형식), `게임 프로필`, `비어 있음`, `다른 프로젝트에서` (other
 * projects; hidden ones only while the group is open, P-05; copies the field set only). Each built-in
 * bundle's sub lists its field names.
 */
@Composable
internal fun SheetScope.BundlePickerContent(
    form: NewProjectForm,
    sources: List<ProjectProfile>,
    onPick: (FieldBundle, Key?) -> Unit,
    templates: List<FieldTemplate> = emptyList(),
    onPickTemplate: (Key) -> Unit = {},
    onOpenCustomEditor: () -> Unit = {},
) {
    val scope = this
    val hasCustom = form.customFields != null || form.customFactionFields != null || form.customEventFields != null
    var showSources by rememberSaveable { mutableStateOf(form.bundle == FieldBundle.FROM_PROJECT && !hasCustom) }
    SheetHeader(title = FieldBundles.ROW_TITLE, onClose = scope::close, closeLabel = NewProjectCopy.CLOSE)
    SheetScrollBody(Modifier.padding(top = 8.dp)) {
        RadioRow(
            title = "직접 구성 · 사용자 지정",
            selected = hasCustom,
            onClick = {
                scope.close()
                onOpenCustomEditor()
            },
            subtitle = if (hasCustom) {
                buildList {
                    form.customFields?.let { add("인물 ${it.size}") }
                    form.customFactionFields?.takeIf { it.isNotEmpty() }?.let { add("국가·세력 ${it.size}") }
                    form.customEventFields?.takeIf { it.isNotEmpty() }?.let { add("사건 ${it.size}") }
                }.joinToString(" · ").ifEmpty { "항목 없음 · 탭해서 편집" }
            } else {
                "인물 · 국가 · 세력 · 사건 속성 드래그 정렬 및 유형 설정"
            },
        )
        FieldBundles.PICKER.forEach { bundle ->
            val names = FieldBundles.fields(bundle).joinToString(" · ") { it.field.name }
            RadioRow(
                title = FieldBundles.label(bundle),
                selected = !hasCustom && (if (bundle == FieldBundle.FROM_PROJECT) showSources else form.bundle == bundle && !showSources),
                onClick = {
                    if (bundle == FieldBundle.FROM_PROJECT) {
                        showSources = true
                    } else {
                        onPick(bundle, null)
                        scope.close()
                    }
                },
                subtitle = names.ifEmpty { null },
                enabled = bundle != FieldBundle.FROM_PROJECT || sources.isNotEmpty(),
            )
        }
        FoldReveal(showSources) {
          Column {
            sources.forEach { project ->
                if (project.hidden) ProtectWindow(WindowProtection.forProject(project.protections))
                RadioRow(
                    title = project.name,
                    selected = !hasCustom && form.bundle == FieldBundle.FROM_PROJECT && form.bundleSourceKey == project.key,
                    onClick = {
                        onPick(FieldBundle.FROM_PROJECT, project.key)
                        scope.close()
                    },
                    modifier = Modifier.padding(start = 16.dp),
                )
            }
          }
        }
        // CST-61: user templates after the built-in rows (visible ones only; the default stays `기본`).
        if (templates.isNotEmpty()) {
            SectionLabel(NewProjectCopy.templateSection(templates.size), Modifier.padding(top = 16.dp, bottom = 4.dp))
            templates.forEach { t ->
                if (t.hidden) ProtectWindow(WindowProtection(secure = true, hideRecentsPreview = true, taskLabel = TaskLabel.APP_NAME))
                RadioRow(
                    title = t.name,
                    selected = !hasCustom && form.bundle == FieldBundle.TEMPLATE && form.bundleTemplateKey == t.key,
                    onClick = {
                        onPickTemplate(t.key)
                        scope.close()
                    },
                    subtitle = FieldTemplates.kindCounts(t),
                )
            }
        }
    }
}
