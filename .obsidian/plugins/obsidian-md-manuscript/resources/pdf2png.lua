-- pdf2png.lua
-- For DOCX output, point PDF figures at their Word-compatible copies.
-- build.py converts them and passes the extension as docx-figure-ext:
-- "svg" (vector, default) or "png" (raster, --png).
local stringify = pandoc.utils.stringify
local ext = "png"

local function Meta(meta)
  if meta["docx-figure-ext"] then
    local value = stringify(meta["docx-figure-ext"])
    if value == "svg" or value == "png" then ext = value end
  end
end

local function Image(el)
  if FORMAT == "docx" then
    el.src = el.src:gsub("%.pdf$", "." .. ext)
  end
  return el
end

return {
  { Meta = Meta },
  { Image = Image },
}
