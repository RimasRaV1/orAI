package lt.orai.live

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.*
import android.graphics.Canvas
import android.os.Build
import android.os.Bundle
import android.provider.AlarmClock
import android.util.SizeF
import android.util.TypedValue.COMPLEX_UNIT_DIP
import android.view.View
import android.widget.RemoteViews
import androidx.core.graphics.createBitmap
import java.time.ZoneId
import kotlin.math.roundToInt

class ClockWidget : WeatherWidget() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext as OrAI
        when (intent.action) {
            ACTION_TOGGLE_SOUND -> {
                SoundService.toggle(app)
                paintClocks(app)
            }
            ACTION_TOGGLE_EXPAND -> {
                val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
                if (id != AppWidgetManager.INVALID_APPWIDGET_ID) {
                    val manager = AppWidgetManager.getInstance(app)
                    val opts = manager.getAppWidgetOptions(id)
                    val h = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT).takeIf { it > 0 }?.toFloat() ?: 140f
                    val currentlyExpanded = resolveWidgetExpanded(
                        app.isWidgetExpanded(id),
                        h,
                        app.state.value.daily.isNotEmpty()
                    )
                    app.setWidgetExpanded(id, !currentlyExpanded)
                    if (!currentlyExpanded && app.state.value.daily.isEmpty()) {
                        app.refresh(true)
                    }
                } else {
                    paintClocks(app)
                }
            }
            Intent.ACTION_DATE_CHANGED, Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED ->
                paintClocks(app)
            else -> super.onReceive(context, intent)
        }
    }

    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        super.onDeleted(context, appWidgetIds)
        (context.applicationContext as OrAI).clearWidgetExpanded(appWidgetIds)
    }

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        update(context.applicationContext as OrAI, manager, id, options)
    }

    companion object {
        const val EDIT = "lt.orai.live.EDIT_CLOCK"
        const val ACTION_TOGGLE_SOUND = "lt.orai.live.TOGGLE_SOUND"
        const val ACTION_TOGGLE_EXPAND = "lt.orai.live.TOGGLE_EXPAND"

        private val dayContainers = intArrayOf(R.id.day0, R.id.day1, R.id.day2, R.id.day3)
        private val dayNames = intArrayOf(R.id.day0Name, R.id.day1Name, R.id.day2Name, R.id.day3Name)
        private val dayIcons = intArrayOf(R.id.day0Icon, R.id.day1Icon, R.id.day2Icon, R.id.day3Icon)
        private val dayTemps = intArrayOf(R.id.day0Temp, R.id.day1Temp, R.id.day2Temp, R.id.day3Temp)

        fun paintClocks(app: OrAI) {
            val manager = AppWidgetManager.getInstance(app)
            for (id in manager.getAppWidgetIds(ComponentName(app, ClockWidget::class.java))) {
                update(app, manager, id, manager.getAppWidgetOptions(id))
            }
        }

        private fun resolveAlarmIntent(app: OrAI): Intent {
            val pm = app.packageManager
            val showAlarms = Intent(AlarmClock.ACTION_SHOW_ALARMS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (pm.resolveActivity(showAlarms, 0) != null) return showAlarms
            val setAlarm = Intent(AlarmClock.ACTION_SET_ALARM).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (pm.resolveActivity(setAlarm, 0) != null) return setAlarm
            return Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }

        @Suppress("DEPRECATION")
        private fun update(app: OrAI, manager: AppWidgetManager, id: Int, options: Bundle) {
            val alarmPending = PendingIntent.getActivity(
                app,
                id * 10 + 1,
                resolveAlarmIntent(app),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            val wallpaperControlPending = PendingIntent.getActivity(
                app,
                id * 10 + 2,
                Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            val soundPending = PendingIntent.getBroadcast(
                app,
                id * 10 + 3,
                Intent(app, ClockWidget::class.java).setAction(ACTION_TOGGLE_SOUND),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            val expandPending = PendingIntent.getBroadcast(
                app,
                id * 10 + 4,
                Intent(app, ClockWidget::class.java)
                    .setAction(ACTION_TOGGLE_EXPAND)
                    .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )

            val explicitExpanded = app.isWidgetExpanded(id)

            fun sized(w: Float, h: Float): RemoteViews {
                val state = app.state.value
                val expanded = resolveWidgetExpanded(explicitExpanded, h, state.daily.isNotEmpty())
                return views(
                    ctx = app,
                    state = state,
                    w = w,
                    h = h,
                    mode = Mode.LIVE,
                    measured = app.widgetInk,
                    expanded = expanded,
                    showControls = w >= 150f
                ).apply {
                    setOnClickPendingIntent(R.id.clockZone, alarmPending)
                    setOnClickPendingIntent(R.id.clockWeather, wallpaperControlPending)
                    setOnClickPendingIntent(R.id.forecastStrip, wallpaperControlPending)
                    setOnClickPendingIntent(R.id.clockSoundBtn, soundPending)
                    setOnClickPendingIntent(R.id.clockExpandBtn, expandPending)
                }
            }

            if (Build.VERSION.SDK_INT >= 31) {
                val sizes = options.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES)
                    ?.filter { it.width > 0 && it.height > 0 }?.distinct()
                if (!sizes.isNullOrEmpty() && sizes.size <= 16) {
                    manager.updateAppWidget(id, RemoteViews(sizes.associateWith { sized(it.width, it.height) }))
                    return
                }
            }
            fun dim(key: String, fallback: Int) = options.getInt(key).takeIf { it > 0 }?.toFloat() ?: fallback.toFloat()
            val w = dim(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250)
            val h = dim(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 110)
            manager.updateAppWidget(
                id,
                RemoteViews(
                    sized(dim(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, w.toInt()), dim(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, h.toInt())),
                    sized(w, h)
                )
            )
        }

        private fun symbolDrawable(symbol: WeatherSymbol): Int = when (symbol) {
            WeatherSymbol.SUN -> R.drawable.i_sun
            WeatherSymbol.MOON -> R.drawable.i_moon
            WeatherSymbol.CLOUD -> R.drawable.i_cloud
            WeatherSymbol.RAIN -> R.drawable.i_cloudrain
            WeatherSymbol.SNOW -> R.drawable.i_snowflake
            WeatherSymbol.FOG -> R.drawable.i_cloudfog
            WeatherSymbol.STORM -> R.drawable.i_cloudstorm
        }

        private fun tintedBitmap(ctx: Context, drawableRes: Int, tint: Int): android.graphics.Bitmap {
            val glyph = ctx.getDrawable(drawableRes)!!.mutate()
            val bitmap = createBitmap(96, 96)
            glyph.setTint(tint)
            glyph.setBounds(0, 0, 96, 96)
            glyph.draw(Canvas(bitmap))
            return bitmap
        }

        fun views(
            ctx: Context,
            state: State,
            w: Float,
            h: Float,
            mode: Mode = Mode.LIVE,
            measured: Int? = null,
            expanded: Boolean = false,
            showControls: Boolean = true
        ): RemoteViews {
            val now = System.currentTimeMillis()
            val data = dialText(state, mode, now, ZoneId.systemDefault(), sky(state.place, now, mode).day > .5f, compact = w < 210f)
            val text = when {
                !state.display.enabled -> data.copy(date = state.tr("Redaguoti", "Edit"))
                data.empty -> data.copy(temperature = "--°")
                else -> data
            }
            val effectiveH = if (expanded) (h - 86f).coerceAtLeast(58f) else h
            val sizes = clockSizes(w, effectiveH, text)
            val view = RemoteViews(ctx.packageName, R.layout.clock_widget)
            val ink = Contrast.resolve(state.display.tone, measured)
            val darkInk = ink != Contrast.WHITE

            for (id in intArrayOf(
                R.id.clockDate, R.id.clockLight, R.id.clockRegular, R.id.clockBold,
                R.id.clockTemp, R.id.forecastHeader
            )) {
                view.setTextColor(id, ink)
            }

            fun show(id: Int, visible: Boolean) = view.setViewVisibility(id, if (visible) View.VISIBLE else View.GONE)
            fun size(id: Int, dp: Float) = view.setTextViewTextSize(id, COMPLEX_UNIT_DIP, dp.coerceAtLeast(1f))

            show(R.id.clockDate, text.date != null)
            size(R.id.clockDate, sizes.date)
            view.setTextViewText(R.id.clockDate, text.date)

            val clocks = listOf(R.id.clockLight, R.id.clockRegular, R.id.clockBold)
            for ((i, id) in clocks.withIndex()) {
                show(id, text.time != null && state.display.weight.ordinal == i)
                size(id, sizes.time)
            }

            val showWeatherRow = text.temperature != null || showControls
            show(R.id.clockControlBar, showWeatherRow)
            show(R.id.clockWeather, text.temperature != null)
            val tempSize = sizes.temperature.coerceAtMost(24f)
            size(R.id.clockTemp, tempSize)
            val tempLabel = if (text.temperature != null && w >= 250f && !expanded) {
                "${text.temperature} · ${state.place.name}"
            } else {
                text.temperature
            }
            view.setTextViewText(R.id.clockTemp, tempLabel)
            show(R.id.clockIcon, text.symbol != null)
            if (Build.VERSION.SDK_INT >= 31 && text.symbol != null) {
                val iconDp = tempSize.coerceIn(14f, 22f)
                view.setViewLayoutWidth(R.id.clockIcon, iconDp, COMPLEX_UNIT_DIP)
                view.setViewLayoutHeight(R.id.clockIcon, iconDp, COMPLEX_UNIT_DIP)
            }
            text.symbol?.let {
                view.setImageViewBitmap(R.id.clockIcon, tintedBitmap(ctx, symbolDrawable(it), ink))
                view.setContentDescription(R.id.clockIcon, (mode.sample ?: state.weather)?.label(state.lt))
            }

            // Sound toggle and expand/collapse buttons
            val pillBg = if (darkInk) R.drawable.widget_pill_light else R.drawable.widget_pill_dark
            show(R.id.clockSoundBtn, showControls)
            show(R.id.clockExpandBtn, showControls)
            if (showControls) {
                view.setInt(R.id.clockSoundBtn, "setBackgroundResource", pillBg)
                view.setInt(R.id.clockExpandBtn, "setBackgroundResource", pillBg)
                val soundIconRes = if (state.soundPlaying) R.drawable.i_volume else R.drawable.i_volumeoff
                val soundTint = if (state.soundPlaying && !darkInk) 0xFFBDEAFF.toInt() else ink
                view.setImageViewBitmap(R.id.clockSoundIcon, tintedBitmap(ctx, soundIconRes, soundTint))
                view.setContentDescription(
                    R.id.clockSoundIcon,
                    if (state.soundPlaying) state.tr("Sustabdyti gamtos garsą", "Stop nature sound")
                    else state.tr("Paleisti gamtos garsą", "Play nature sound")
                )

                val expandIconRes = if (expanded) R.drawable.i_chevronup else R.drawable.i_chevrondown
                view.setImageViewBitmap(R.id.clockExpandIcon, tintedBitmap(ctx, expandIconRes, ink))
                view.setContentDescription(
                    R.id.clockExpandIcon,
                    if (expanded) state.tr("Sutraukti prognozę", "Collapse forecast")
                    else state.tr("Išskleisti kelių dienų prognozę", "Expand multi-day forecast")
                )
            }

            // Expandable multi-day forecast strip
            show(R.id.forecastStrip, expanded)
            if (expanded) {
                val glassBg = if (darkInk) R.drawable.widget_glass_light else R.drawable.widget_glass_dark
                view.setInt(R.id.forecastStrip, "setBackgroundResource", glassBg)
                val currentCond = (mode.sample ?: state.weather)?.label(state.lt) ?: state.tr("Kelių dienų prognozė", "Multi-day forecast")
                view.setTextViewText(R.id.forecastHeader, "${state.place.name} · $currentCond")

                val days = upcomingDays(state.daily, 4)
                for (i in 0 until 4) {
                    val day = days.getOrNull(i)
                    show(dayContainers[i], day != null)
                    if (day != null) {
                        view.setTextColor(dayNames[i], ink)
                        view.setTextColor(dayTemps[i], ink)
                        view.setTextViewText(dayNames[i], shortWeekday(day.date, state.lt))
                        view.setImageViewBitmap(dayIcons[i], tintedBitmap(ctx, symbolDrawable(day.symbol()), ink))
                        view.setTextViewText(dayTemps[i], "${day.tempMax.roundToInt()}°/${day.tempMin.roundToInt()}°")
                    }
                }
                if (days.isEmpty()) {
                    view.setTextViewText(
                        R.id.forecastHeader,
                        state.tr("${state.place.name} · Kraunama prognozė…", "${state.place.name} · Loading forecast…")
                    )
                }
            }
            return view
        }
    }
}
