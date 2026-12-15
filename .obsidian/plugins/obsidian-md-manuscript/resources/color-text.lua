local color_map = {
  red = "#FF0000",
  blue = "#0000FF",
  green = "#008000",
  yellow = "#FFFF00",
  orange = "#FFA500",
  purple = "#800080",
  pink = "#FFC0CB",
  black = "#000000",
  white = "#FFFFFF",
  gray = "#808080",
  grey = "#808080",
  brown = "#A52A2A",
  cyan = "#00FFFF",
  magenta = "#FF00FF"
}

local function normalize_color(color)
  if not color then return "#FF0000" end
  color = color:lower():gsub("%s+", "")
  return color_map[color] or color
end

local function hex_to_rgb(hex)
  hex = hex:gsub("#", "")
  if #hex == 6 then
    return tonumber(hex:sub(1,2), 16), tonumber(hex:sub(3,4), 16), tonumber(hex:sub(5,6), 16)
  elseif #hex == 3 then
    return tonumber(hex:sub(1,1), 16) * 17,
           tonumber(hex:sub(2,2), 16) * 17,
           tonumber(hex:sub(3,3), 16) * 17
  end
  return 255, 0, 0
end

local function make_colored_span(inlines, color)
  local norm = normalize_color(color)
  local r, g, b = hex_to_rgb(norm)

  if FORMAT:match('latex') or FORMAT:match('pdf') then
    -- Wrap the inlines in a colour group instead of flattening them with
    -- stringify: flattening dropped all inner formatting and turned
    -- cross-references and citations into literal text, so an underscore in
    -- a label (e.g. @Fig:microcontroller_wires) reached LaTeX unescaped and
    -- aborted the build with "Missing $ inserted".
    -- A space immediately after \color[RGB]{...} is swallowed by TeX, so
    -- hoist leading and trailing spaces out of the colour group.
    local body = {}
    for _, c in ipairs(inlines) do
      table.insert(body, c)
    end
    local lead, trail = nil, nil
    if body[1] and body[1].t == 'Space' then
      lead = table.remove(body, 1)
    end
    if body[#body] and body[#body].t == 'Space' then
      trail = table.remove(body)
    end

    local out = {}
    if lead then table.insert(out, lead) end
    table.insert(
      out,
      pandoc.RawInline('latex', string.format('{\\color[RGB]{%d,%d,%d}', r, g, b))
    )
    for _, c in ipairs(body) do
      table.insert(out, c)
    end
    table.insert(out, pandoc.RawInline('latex', '}'))
    if trail then table.insert(out, trail) end
    return out
  elseif FORMAT:match('docx') then
    local span = pandoc.Span(inlines)
    span.attributes['custom-style'] = nil
    span.attributes['color'] = string.format("%02X%02X%02X", r, g, b)
    return span
  else
    return nil
  end
end

local function process_inlines(inlines)
  local result = {}
  local i = 1

  while i <= #inlines do
    local el = inlines[i]

    if el.t == 'RawInline' and el.format == 'html' then
      local color = el.text:match('<font%s+color%s*=%s*"([^"]+)">')
      if color then
        local content = {}
        i = i + 1

        while i <= #inlines do
          local current = inlines[i]
          if current.t == 'RawInline' and current.format == 'html' and current.text:match('</font>') then
            break
          end
          table.insert(content, current)
          i = i + 1
        end

        if FORMAT:match('latex') or FORMAT:match('pdf') or FORMAT:match('docx') then
          local colored = make_colored_span(content, color)
          if colored then
            -- make_colored_span returns a list of inlines for LaTeX/PDF and a
            -- single Span for DOCX; splice either into the result.
            if colored.t == nil then
              for _, c in ipairs(colored) do
                table.insert(result, c)
              end
            else
              table.insert(result, colored)
            end
          else
            for _, c in ipairs(content) do
              table.insert(result, c)
            end
          end
        else
          table.insert(result, el)
          for _, c in ipairs(content) do
            table.insert(result, c)
          end
          table.insert(result, pandoc.RawInline('html', '</font>'))
        end
      else
        table.insert(result, el)
      end
    else
      table.insert(result, el)
    end
    i = i + 1
  end

  return result
end

return {
  {
    Para = function(para)
      para.content = process_inlines(para.content)
      return para
    end,
    Plain = function(plain)
      plain.content = process_inlines(plain.content)
      return plain
    end
  }
}
