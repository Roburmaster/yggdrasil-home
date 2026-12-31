package no.yggdrasil.wallpanel.ui

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.InsetDrawable
import android.graphics.drawable.RippleDrawable
import android.text.InputType
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.Switch
import android.widget.TextView
import no.yggdrasil.wallpanel.R
import no.yggdrasil.wallpanel.core.IgnoreMask
import no.yggdrasil.wallpanel.core.LumaGrid

/** Colours from Yggdrasil Home (index.css and its slate, cyan, emerald, amber and rose accents). */
object Palette {
    const val BACKGROUND = 0xFF080C14.toInt()
    const val CARD_TOP = 0xFF151E30.toInt()
    const val CARD_BOTTOM = 0xFF0E1422.toInt()
    const val BORDER = 0x2694A3B8
    const val FIELD = 0xFF0B1120.toInt()
    const val TEXT = 0xFFF1F5F9.toInt()
    const val MUTED = 0xFF94A3B8.toInt()
    const val CYAN = 0xFF22D3EE.toInt()
    const val EMERALD = 0xFF34D399.toInt()
    const val AMBER = 0xFFFCD34D.toInt()
    const val ROSE = 0xFFFDA4AF.toInt()
}

enum class Tone(val color: Int) { PLAIN(Palette.TEXT), GOOD(Palette.EMERALD), WARN(Palette.AMBER), BAD(Palette.ROSE) }

fun View.dp(value: Int) = context.dp(value)
fun Context.dp(value: Int) = (value * resources.displayMetrics.density + 0.5f).toInt()

fun rounded(context: Context, color: Int, radius: Int = 12, border: Int = 0) = GradientDrawable().apply {
    setColor(color)
    cornerRadius = context.dp(radius).toFloat()
    if (border != 0) setStroke(context.dp(1), border)
}

fun Context.label(text: CharSequence, size: Float = 16f, color: Int = Palette.TEXT, bold: Boolean = false) = TextView(this).apply {
    this.text = text
    textSize = size
    setTextColor(color)
    if (bold) typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
}

fun Context.button(text: CharSequence, primary: Boolean = false, tone: Int = Palette.CYAN, action: () -> Unit) = TextView(this).apply {
    this.text = text
    textSize = 16f
    gravity = Gravity.CENTER
    minHeight = dp(52)
    setPadding(dp(22), dp(12), dp(22), dp(12))
    typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
    setTextColor(if (primary) Palette.BACKGROUND else tone)
    val shape = if (primary) rounded(context, tone) else rounded(context, tone and 0x1FFFFFFF, 12, tone and 0x59FFFFFF)
    background = RippleDrawable(ColorStateList.valueOf(0x33FFFFFF), shape, null)
    isClickable = true
    isFocusable = true
    accessibilityDelegate = object : View.AccessibilityDelegate() {
        override fun onInitializeAccessibilityNodeInfo(host: View, info: android.view.accessibility.AccessibilityNodeInfo) {
            super.onInitializeAccessibilityNodeInfo(host, info)
            info.className = "android.widget.Button"
        }
    }
    setOnClickListener { action() }
}

/** Small and faint, so it does not compete with the dashboard. The touch area is larger than the picture. */
fun Context.settingsButton(action: () -> Unit) = ImageView(this).apply {
    setImageResource(R.drawable.ic_settings)
    contentDescription = context.getString(R.string.settings)
    val edge = dp(10)
    background = RippleDrawable(ColorStateList.valueOf(0x33FFFFFF), InsetDrawable(rounded(context, 0x99080C14.toInt(), 18), edge), null)
    setPadding(dp(18), dp(18), dp(18), dp(18))
    imageAlpha = 150
    setOnClickListener { action() }
}

fun Context.column(padding: Int = 0) = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL
    setPadding(dp(padding), dp(padding), dp(padding), dp(padding))
}

fun LinearLayout.put(view: View, top: Int = 0, width: Int = ViewGroup.LayoutParams.MATCH_PARENT) {
    val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
    addView(view, LinearLayout.LayoutParams(width, wrap).apply { topMargin = dp(top) })
}

/** Builds one settings page out of cards. */
class Page(val context: Context, private val root: LinearLayout) {
    fun card(title: String, content: Card.() -> Unit) {
        val box = context.column(22).apply {
            background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(Palette.CARD_TOP, Palette.CARD_BOTTOM)).apply {
                cornerRadius = dp(18).toFloat()
                setStroke(dp(1), Palette.BORDER)
            }
        }
        box.put(context.label(title, 18f, bold = true))
        Card(context, box).content()
        root.put(box, if (root.childCount == 0) 0 else 16)
    }
}

class Card(val context: Context, val box: LinearLayout) {
    fun note(text: CharSequence, tone: Tone? = null): TextView =
        context.label(text, 14.5f, tone?.color ?: Palette.MUTED).apply { setLineSpacing(0f, 1.15f) }.also { box.put(it, 10) }

    fun value(name: String, text: CharSequence, tone: Tone = Tone.PLAIN): TextView {
        val row = LinearLayout(context)
        val result = context.label(text, 15f, tone.color).apply { setTextIsSelectable(false) }
        row.addView(context.label(name, 15f, Palette.MUTED), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 2f))
        row.addView(result, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 3f))
        box.put(row, 10)
        return result
    }

    @SuppressLint("UseSwitchCompatOrMaterialCode") // The app has no AppCompat, to stay light on 2 GB RAM.
    fun toggle(name: String, detail: String?, value: Boolean, change: (Boolean) -> Unit) {
        val switch = Switch(context).apply {
            text = name
            textSize = 16f
            setTextColor(Palette.TEXT)
            minHeight = dp(52)
            isChecked = value
            thumbTintList = states(Palette.CYAN, 0xFFCBD5E1.toInt())
            trackTintList = states(Palette.CYAN, 0xFF64748B.toInt())
            setOnCheckedChangeListener { _, checked -> change(checked) }
        }
        box.put(switch, 8)
        if (detail != null) box.put(context.label(detail, 14f, Palette.MUTED))
    }

    private fun states(on: Int, off: Int) =
        ColorStateList(arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()), intArrayOf(on, off))

    fun slider(name: String, value: Int, range: IntRange, step: Int = 1, format: (Int) -> String, change: (Int) -> Unit) {
        val head = LinearLayout(context)
        val shown = context.label(format(value), 16f, Palette.CYAN, true)
        head.addView(context.label(name), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        head.addView(shown)
        box.put(head, 16)
        box.put(SeekBar(context).apply {
            max = (range.last - range.first) / step
            progress = (value - range.first) / step
            contentDescription = name
            progressTintList = ColorStateList.valueOf(Palette.CYAN)
            thumbTintList = ColorStateList.valueOf(Palette.CYAN)
            minimumHeight = dp(44)
            setPadding(dp(16), dp(12), dp(16), dp(12))
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(bar: SeekBar, position: Int, fromUser: Boolean) {
                    shown.text = format(range.first + position * step)
                    if (fromUser) change(range.first + position * step)
                }

                override fun onStartTrackingTouch(bar: SeekBar) = Unit
                override fun onStopTrackingTouch(bar: SeekBar) = Unit
            })
        }, 2)
    }

    fun <T> choice(name: String?, options: List<Pair<T, String>>, selected: T, change: (T) -> Unit) {
        if (name != null) box.put(context.label(name), 16)
        val row = LinearLayout(context)
        val views = options.map { (_, text) ->
            context.label(text, 15f).apply {
                gravity = Gravity.CENTER
                minHeight = dp(50)
                setPadding(dp(10), dp(8), dp(10), dp(8))
            }
        }
        fun paint(current: T) = views.forEachIndexed { i, view ->
            val on = options[i].first == current
            view.setTextColor(if (on) Palette.CYAN else Palette.MUTED)
            view.isSelected = on
            view.background = rounded(context, if (on) 0x2622D3EE else Palette.FIELD, 12, if (on) 0x6622D3EE else Palette.BORDER)
        }
        views.forEachIndexed { i, view ->
            view.setOnClickListener {
                paint(options[i].first)
                change(options[i].first)
            }
            row.addView(view, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f).apply { if (i > 0) leftMargin = context.dp(8) })
        }
        paint(selected)
        box.put(row, 10)
    }

    fun field(name: String, value: String, hint: String, type: Int = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI): EditText {
        box.put(context.label(name, 15f, Palette.MUTED), 14)
        return context.input(value, hint, type).also { box.put(it, 6) }
    }

    fun buttons(vararg views: View) {
        val row = LinearLayout(context)
        views.forEachIndexed { i, view ->
            row.addView(view, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                .apply { if (i > 0) leftMargin = context.dp(10) })
        }
        box.put(row, 16)
    }
}

fun Context.input(value: String, hint: String, type: Int) = EditText(this).apply {
    setText(value)
    this.hint = hint
    textSize = 17f
    inputType = type
    setTextColor(Palette.TEXT)
    setHintTextColor(0xFF64748B.toInt())
    minHeight = dp(54)
    setPadding(dp(16), dp(12), dp(16), dp(12))
    background = rounded(context, Palette.FIELD, 12, 0x4094A3B8)
    // Do not let the keyboard cover the whole landscape screen.
    imeOptions = EditorInfo.IME_FLAG_NO_EXTRACT_UI or EditorInfo.IME_ACTION_DONE
}

/** What the motion detector sees: 32 by 24 cells, never a picture of a person. */
@SuppressLint("ViewConstructor") // Never used from a layout file.
class MotionView(context: Context, private var mask: IgnoreMask, private val change: (IgnoreMask) -> Unit) : View(context) {
    private val paint = Paint()
    private var grid: FloatArray? = null
    private var changed = BooleanArray(LumaGrid.SIZE)

    fun show(grid: FloatArray, changed: BooleanArray) {
        this.grid = grid
        this.changed = changed
        invalidate()
    }

    override fun onMeasure(widthSpec: Int, heightSpec: Int) {
        val width = minOf(MeasureSpec.getSize(widthSpec), dp(480))
        setMeasuredDimension(width, width * 3 / 4)
    }

    override fun onDraw(canvas: Canvas) {
        val cw = width / LumaGrid.WIDTH.toFloat()
        val ch = height / LumaGrid.HEIGHT.toFloat()
        val values = grid
        for (i in 0 until LumaGrid.SIZE) {
            val x = i % LumaGrid.WIDTH
            val y = i / LumaGrid.WIDTH
            val luma = values?.get(i)?.toInt()?.coerceIn(0, 255) ?: 16
            paint.color = when {
                changed[i] -> Palette.CYAN
                else -> 0xFF000000.toInt() or (luma shl 16) or (luma shl 8) or luma
            }
            // Mirrored, so that it moves like a mirror when you stand in front of it.
            val left = width - (x + 1) * cw
            canvas.drawRect(left, y * ch, left + cw + 1, (y + 1) * ch + 1, paint)
        }
        val mw = width / IgnoreMask.COLUMNS.toFloat()
        val mh = height / IgnoreMask.ROWS.toFloat()
        for (row in 0 until IgnoreMask.ROWS) for (column in 0 until IgnoreMask.COLUMNS) {
            val left = width - (column + 1) * mw
            if (mask.ignored(column, row)) {
                paint.style = Paint.Style.FILL
                paint.color = 0x99BE123C.toInt()
                canvas.drawRect(left, row * mh, left + mw, (row + 1) * mh, paint)
            }
            paint.style = Paint.Style.STROKE
            paint.color = 0x33FFFFFF
            canvas.drawRect(left, row * mh, left + mw, (row + 1) * mh, paint)
            paint.style = Paint.Style.FILL
        }
    }

    @SuppressLint("ClickableViewAccessibility") // Purely visual. Sensitivity is the accessible alternative.
    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (event.action == MotionEvent.ACTION_UP) {
            val column = ((width - event.x) / width * IgnoreMask.COLUMNS).toInt().coerceIn(0, IgnoreMask.COLUMNS - 1)
            val row = (event.y / height * IgnoreMask.ROWS).toInt().coerceIn(0, IgnoreMask.ROWS - 1)
            mask = mask.toggled(column, row)
            change(mask)
            invalidate()
        }
        return true
    }
}
