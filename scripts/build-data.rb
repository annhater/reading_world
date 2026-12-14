#!/usr/bin/env ruby

require "csv"
require "fileutils"
require "json"
require "pathname"
require "uri"

ROOT = File.expand_path("..", __dir__)
DATABASE = File.join(ROOT, "Books and countries database")
CSV_PATH = File.join(ROOT, "Books and countries database 22884b581f708076918eff8e101fb7dd.csv")
BOOK_CSV_PATH = File.join(ROOT, "data", "books.csv")
BONUS_CSV_PATH = File.join(ROOT, "Bonus countries 22884b581f708006a7ffdb889da0bbd2.csv")
ISO_CODES_PATH = "/usr/share/iso-codes/json/iso_3166-1.json"
OUTPUT_PATH = File.join(ROOT, "data", "countries.json")
BONUS_GEOGRAPHY_DEFAULTS = {
  "kosovo" => { "continent" => "Europe", "subregion" => "Southern Europe" },
  "republic of china taiwan" => { "continent" => "Asia", "subregion" => "Eastern Asia" },
  "kurdistan" => { "continent" => "Asia", "subregion" => "Western Asia" }
}.freeze

def normalize(value)
  value.to_s
       .unicode_normalize(:nfkd)
       .gsub(/\p{Mn}/, "")
       .downcase
       .gsub(/[^a-z0-9]+/, " ")
       .strip
end

def country_page_index
  Dir.glob(File.join(DATABASE, "*.md")).each_with_object({}) do |path, pages|
    content = File.read(path, encoding: "utf-8")
    title = content[/\A#\s+(.+)$/, 1]
    next unless title

    pages[normalize(title)] = [path, content]
    filename_title = File.basename(path).sub(/\s+[0-9a-f]{24,}\.md\z/i, "")
    pages[normalize(filename_title)] ||= [path, content]
  end
end

def details_for(country, pages)
  names = [country]
  names << country.sub(/\s*\[[^\]]+\]\s*\z/, "")
  names << country.sub(/\s*\([^)]*\)\s*\z/, "")
  match = names.lazy.map { |name| pages[normalize(name)] }.find(&:itself)
  return {} unless match

  path, content = match
  metadata = content.lines.take_while { |line| line.strip != "---" }
                    .each_with_object({}) do |line, facts|
    key, value = line.match(/\A([^:]+):\s*(.*)\z/)&.captures
    next unless key && value && !%w[Book options Chosen book].include?(key)

    facts[key.strip] = value.strip unless value.strip.empty?
  end
  content.scan(/\*\*([^*]+)\*\*\s*:?\s*([^\n]*)/).each do |key, value|
    clean_key = key.sub(/\A-\s*/, "").sub(/:\s*\z/, "").strip
    clean_value = value.sub(/\A:\s*/, "").strip
    metadata[clean_key] = clean_value unless clean_value.empty?
  end
  wiki = content.split(/^---\s*$/, 2)[1].to_s
               .lines
               .map(&:strip)
               .reject { |line| line.empty? || line.start_with?("#", "!", "-", "|") }
               .first(3)
               .join(" ")
               .gsub(/\*\*([^*]+)\*\*/, "\\1")
               .gsub(/\*([^*]+)\*/, "\\1")
               .gsub(/\s+/, " ")
  wiki = wiki.split(/\s+/).take(105).join(" ")
  wiki += "…" if wiki.length < content.length && wiki.length > 0

  {
    "facts" => metadata,
    "wiki" => wiki,
    "source" => Pathname.new(path).relative_path_from(Pathname.new(ROOT)).to_s
  }
end

def country_aliases(country)
  [country, country.sub(/\s*\[[^\]]+\]\s*\z/, ""), country.sub(/\s*\([^)]*\)\s*\z/, "")]
    .concat(country.scan(/\(([^)]+)\)|\[([^\]]+)\]/).flatten.compact)
    .map { |name| normalize(name) }
end

def flag_code_for(country, iso_names)
  aliases = {
    "democratic republic of the congo dr congo" => "CD",
    "eswatini swaziland" => "SZ",
    "the gambia" => "GM",
    "holy see vatican city" => "VA",
    "iran islamic republic of" => "IR",
    "republic of korea south korea" => "KR",
    "republic of china taiwan" => "TW",
    "lao people s democratic republic laos" => "LA",
    "micronesia federated states of" => "FM",
    "moldova republic of" => "MD",
    "north korea" => "KP",
    "palestine state of" => "PS",
    "russian federation" => "RU",
    "state of palestine" => "PS",
    "syria syrian arab republic" => "SY",
    "taiwan" => "TW",
    "tanzania united republic of" => "TZ",
    "united states of america" => "US",
    "venezuela bolivarian republic of" => "VE",
    "viet nam" => "VN"
  }
  key = normalize(country)
  return aliases[key] if aliases.key?(key)

  country_aliases(country).each do |candidate|
    return iso_names[candidate] if iso_names.key?(candidate)
  end
  nil
end

def author_parts(value)
  value.to_s.split(/\s*;\s*/).filter_map do |author|
    next if author.empty?

    urls = author.scan(%r{https?://[^\s,]+})
    author_text = author.gsub(%r{https?://[^\s,]+}, "")
                        .gsub(/\(\s*\)/, "")
                        .gsub(/\s{2,}/, " ")
                        .gsub(/[ ,]+\z/, "")
                        .strip
    if urls.any? && author_text.empty?
      urls.map do |url|
        slug = URI.parse(url).path.split("/").reject(&:empty?).last.to_s
        name = slug.tr("_", " ")
        { "name" => name.empty? ? "Author details" : name, "url" => url }
      end
    else
      [{ "name" => author_text.empty? ? author : author_text, "url" => urls.first }]
    end
  end.flatten
end

unless File.file?(CSV_PATH)
  abort "Could not find the challenge CSV: #{CSV_PATH}"
end
abort "Could not find the editable book catalog CSV: #{BOOK_CSV_PATH}" unless File.file?(BOOK_CSV_PATH)
abort "Could not find the bonus country CSV: #{BONUS_CSV_PATH}" unless File.file?(BONUS_CSV_PATH)

book_headers = CSV.read(BOOK_CSV_PATH, headers: true, encoding: "bom|utf-8").headers
required_book_headers = ["Title", "Authors", "Countries", "Genre", "Description",
                         "First published year", "Language", "Format", "Pages",
                         "Publication date", "Publisher", "Cover URL"]
missing_book_headers = required_book_headers - book_headers
abort "The book catalog is missing required columns: #{missing_book_headers.join(", ")}" unless missing_book_headers.empty?

pages = country_page_index
countries = CSV.read(CSV_PATH, headers: true, encoding: "bom|utf-8")
                .filter_map do |row|
  name = row["Country"].to_s.strip
  next if name.empty?

  {
    "name" => name,
    "number" => row["Number"].to_s.strip,
    "continent" => row["Continent"].to_s.strip,
    "subregion" => row["Geographical subregions"].to_s.strip,
    "languages" => row["Language spoken"].to_s.strip,
    "bookOptions" => row["Book options"].to_s.strip,
    "chosenBook" => row["Chosen book"].to_s.strip,
    "annaRead" => row["Anna"].to_s.strip,
    "lenaRead" => row["Lena"].to_s.strip
  }.merge(details_for(name, pages))
end

bonus_countries = CSV.read(BONUS_CSV_PATH, headers: true, encoding: "bom|utf-8")
                     .filter_map do |row|
  name = row["Name"].to_s.strip
  next if name.empty? || name.casecmp("Country").zero?

  geography = BONUS_GEOGRAPHY_DEFAULTS.fetch(normalize(name), {})
  source_region = row["Continent"].to_s.strip
  continent = source_region.empty? ? geography.fetch("continent", "") : source_region
  subregion = row["Geographical subregions"].to_s.strip
  if subregion.empty?
    subregion = geography.fetch("subregion", "")
    subregion = source_region if subregion.empty? && !source_region.empty? &&
                                 !%w[africa asia europe australia oceania antarctica north\ america south\ america n\ america s\ america].include?(normalize(source_region))
  end

  {
    "name" => name,
    "number" => row["Number"].to_s.strip,
    "continent" => continent,
    "subregion" => subregion,
    "languages" => "",
    "bookOptions" => row["Book options"].to_s.strip,
    "chosenBook" => row["Chosen book"].to_s.strip,
    "isBonus" => true
  }.merge(details_for(name, pages))
end
countries.concat(bonus_countries)

iso_names = if File.file?(ISO_CODES_PATH)
              JSON.parse(File.read(ISO_CODES_PATH)).fetch("3166-1").each_with_object({}) do |entry, names|
[entry["name"], entry["official_name"], entry["common_name"]].compact.each do |name|
  names[normalize(name)] = entry["alpha_2"]
end
              end
            else
              {}
            end
countries.each { |country| country["flagCode"] = flag_code_for(country["name"], iso_names) }

country_names = countries.each_with_object({}) do |country, names|
  country_aliases(country["name"]).each { |name| names[name] = country }
end
books = CSV.read(BOOK_CSV_PATH, headers: true, encoding: "bom|utf-8")
            .filter_map.with_index do |row, index|
  title = row["Title"].to_s.strip
  next if title.empty?

  related_names = row["Countries"].to_s.split(/\s*;\s*/).reject(&:empty?)
  linked_countries = related_names.filter_map do |name|
    country_aliases(name).lazy.map { |alias_name| country_names[alias_name] }.find(&:itself)
  end.uniq
  author_list = author_parts(row["Authors"])
  cover_url = row["Cover URL"].to_s.strip
  unless cover_url.empty?
    begin
      parsed_cover_url = URI.parse(cover_url)
    rescue URI::InvalidURIError
      abort "Invalid cover URL for #{title.inspect}: #{cover_url}"
    end
    unless %w[http https].include?(parsed_cover_url.scheme) && parsed_cover_url.host
      abort "Cover URL for #{title.inspect} must be an absolute HTTP or HTTPS URL."
    end
  end
  record = {
    "id" => "book-#{index + 1}",
    "title" => title,
    "authors" => author_list,
    "countries" => linked_countries.map { |country| country["name"] },
    "genre" => row["Genre"].to_s.strip,
    "description" => row["Description"].to_s.strip,
    "firstPublishedYear" => row["First published year"].to_s.strip,
    "language" => row["Language"].to_s.strip,
    "format" => row["Format"].to_s.strip,
    "pages" => row["Pages"].to_s.strip,
    "publicationDate" => row["Publication date"].to_s.strip,
    "publisher" => row["Publisher"].to_s.strip,
    "coverUrl" => cover_url
  }
  linked_countries.each { |country| (country["books"] ||= []) << record["id"] }
  record
end

FileUtils.mkdir_p(File.dirname(OUTPUT_PATH)) unless Dir.exist?(File.dirname(OUTPUT_PATH))
output = { "countries" => countries, "books" => books }
File.write(OUTPUT_PATH, JSON.pretty_generate(output) + "\n", mode: "w:UTF-8")
wiki_count = countries.count { |country| !country.fetch("wiki", "").empty? }
puts "Built #{countries.length} country records (#{bonus_countries.length} bonus), #{books.length} catalog books (#{wiki_count} with wiki excerpts) at #{OUTPUT_PATH}"
